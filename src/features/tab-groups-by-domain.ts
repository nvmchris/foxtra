import { reportError } from "../core/errors";
import { type Feature, on } from "../core/feature";
import { getSetting, onSetting, setting } from "../core/settings";
import { domainOf, planDomainGroups } from "../shared/group-plan";
import { groupTabs } from "../shared/tab-groups";

const ID = "tab-groups-by-domain";
const minTabs = setting(
  `${ID}.minTabs`,
  2,
  (v) => typeof v === "number" && Number.isInteger(v) && v >= 1,
);

// Both are in storage.session: they must outlive the background page, and group ids do not
// survive a restart. GROUPS: group id -> domain, for the groups this feature created.
// LEFT: tab id -> domain, for the tabs the user took out of a group.
const GROUPS = `${ID}.groups`;
const LEFT = `${ID}.left`;
type Domains = Record<number, string>;

const read = async (key: string) =>
  ((await browser.storage.session.get(key))[key] ?? {}) as Domains;

// One write at a time, so that none gets lost.
let writes: Promise<void> = Promise.resolve();

function remember(key: string, id: number, next: (old?: string) => string | undefined) {
  writes = writes
    .then(async () => {
      const map = await read(key);
      const value = next(map[id]);
      if (value === map[id]) return;
      if (value === undefined) delete map[id];
      else map[id] = value;
      await browser.storage.session.set({ [key]: map });
    })
    .catch((error) => reportError(ID, "store group state", error));
  return writes;
}

// One sweep at a time: two events must not both create a group for the same domain.
let queue: Promise<void> = Promise.resolve();
/** Sweeps that have not started yet; a new request for the same window joins them. */
const waiting = new Map<number | undefined, Promise<void>>();
/** Raised by stop(), which cancels the sweeps requested before it. */
let generation = 0;

function sweep(windowId?: number): Promise<void> {
  const pending = waiting.get(undefined) ?? waiting.get(windowId);
  if (pending) return pending;
  const requested = generation;
  const run = queue.then(() => {
    if (requested !== generation) return;
    waiting.delete(windowId);
    return groupAll(requested, windowId);
  });
  waiting.set(windowId, run);
  queue = run.catch(() => {});
  return run;
}

async function groupAll(requested: number, windowId?: number) {
  const min = await getSetting(minTabs);
  const tabs = await browser.tabs.query(windowId === undefined ? {} : { windowId });
  // After the query: the events that arrived before its answer are then stored.
  await writes;
  const left = await read(LEFT);
  const owned = new Map(Object.entries(await read(GROUPS)).map(([id, d]) => [Number(id), d]));
  const free = tabs.filter((t) => t.id === undefined || left[t.id] !== domainOf(t.url));
  for (const plan of planDomainGroups(free, min, owned)) {
    if (requested !== generation) return;
    // A tab or group may be gone by now. That must not stop the other groups.
    try {
      const { groupId, windowId } = plan;
      const id = await groupTabs(plan.tabIds, groupId === undefined ? { windowId } : { groupId });
      if (groupId === undefined) await remember(GROUPS, id, () => plan.domain);
    } catch (error) {
      await reportError(ID, "group tabs", error);
    }
  }
}

export const tabGroupsByDomain: Feature = {
  id: ID,
  name: "Group tabs by domain",
  description:
    "Puts ungrouped tabs of one domain into a tab group. Your own groups are not changed, and the groups stay when you switch this off.",
  category: "tabgroups",
  permissions: ["tabs"],
  settings: [
    { setting: minTabs, control: { type: "number", label: "Minimum tabs per group", min: 1 } },
  ],
  listeners: [
    on(
      () => browser.tabs.onCreated,
      (tab: browser.tabs.Tab) => sweep(tab.windowId),
    ),
    on(
      () => browser.tabs.onUpdated,
      (
        tabId: number,
        change: { url?: string; status?: string; groupId?: number },
        tab: browser.tabs.Tab,
      ) => {
        const domain = domainOf(tab.url);
        if (change.groupId !== undefined) {
          // This feature never ungroups, so leaving a group was the user's doing.
          const out = change.groupId < 0 && !tab.pinned;
          return remember(LEFT, tabId, () => (out ? domain : undefined));
        }
        if (change.url !== undefined) {
          remember(LEFT, tabId, (old) => (old === domain ? old : undefined));
        }
        if (change.url !== undefined || change.status === "complete") return sweep(tab.windowId);
      },
    ),
    onSetting(minTabs, () => sweep()),
  ],
  // Not awaited: events wait for start(), and the one that woke the page may say that the
  // user took a tab out of its group. The sweep must see that.
  start: () => {
    if (!browser.tabs.group) throw new Error("This Firefox has no tab groups");
    sweep().catch((error) => reportError(ID, "group tabs", error));
  },
  // The groups stay: they are part of the user's tab strip now.
  stop: async () => {
    generation++;
    waiting.clear();
    await queue;
    await writes;
    await browser.storage.session.remove([GROUPS, LEFT]);
  },
};
