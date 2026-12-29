import { reportError } from "../core/errors";
import { on } from "../core/feature";
import { batchedStorage } from "./batched-storage";
import { planDomainGroups } from "./group-plan";
import { t } from "./i18n";
import { groupTabs } from "./tab-groups";

/** The group name a URL belongs to (a domain, a rule), or undefined for none. */
export type KeyOf = (url: string | undefined) => string | undefined;

/** Group id to the key it was made for, in storage.session, per feature. */
export const ownedGroupsKey = (id: string) => `${id}.groups`;
type Keys = Record<number, string>;

const parse = (stored: unknown) => (stored ?? {}) as Keys;
const read = async (key: string) => parse((await browser.storage.session.get(key))[key]);

/**
 * Keeps ungrouped tabs with the same key in one group per window. Only groups made here are
 * joined, and a tab the user took out is left alone until its key changes.
 */
export function autoGroup(id: string, config: () => Promise<{ min: number; keyOf: KeyOf }>) {
  // Both are in storage.session: they must outlive the background page, and group ids do not
  // survive a restart. GROUPS: group id -> key, for the groups this feature created.
  // LEFT: tab id -> key, for the tabs the user took out of a group.
  const GROUPS = ownedGroupsKey(id);
  const LEFT = `${id}.left`;

  const groupsStore = batchedStorage("session", GROUPS, parse);
  const leftStore = batchedStorage("session", LEFT, parse);

  function remember(
    store: typeof groupsStore,
    entry: number,
    next: (old?: string) => string | undefined | Promise<string | undefined>,
  ) {
    return store
      .update(async (map) => {
        const value = await next(map[entry]);
        if (value === undefined) delete map[entry];
        else map[entry] = value;
      })
      .catch((error) => reportError(id, "store group state", error));
  }

  // One sweep at a time: two events must not both create a group for the same key.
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
    const { min, keyOf } = await config();
    const tabs = await browser.tabs.query(windowId === undefined ? {} : { windowId });
    // After the query: the events that arrived before its answer are then stored.
    await Promise.all([groupsStore.settled(), leftStore.settled()]);
    const left = await read(LEFT);
    const owned = new Map(Object.entries(await read(GROUPS)).map(([g, k]) => [Number(g), k]));
    // Only tabs the user took out are held back; one without a key still shows what a group is.
    const free = tabs.filter(
      (t) => t.id === undefined || left[t.id] === undefined || left[t.id] !== keyOf(t.url),
    );
    for (const plan of planDomainGroups(free, min, owned, keyOf)) {
      if (requested !== generation) return;
      // A tab or group may be gone by now. That must not stop the other groups.
      try {
        const { groupId, windowId } = plan;
        const made = await groupTabs(
          plan.tabIds,
          groupId === undefined ? { windowId } : { groupId },
        );
        if (groupId === undefined) await remember(groupsStore, made, () => plan.domain);
      } catch (error) {
        await reportError(id, "group tabs", error);
      }
    }
  }

  return {
    sweep,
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
          if (change.groupId !== undefined) {
            // These features never ungroup, so leaving a group was the user's doing.
            const out = change.groupId < 0 && !tab.pinned;
            return remember(leftStore, tabId, async () =>
              out ? (await config()).keyOf(tab.url) : undefined,
            );
          }
          if (change.url !== undefined) {
            remember(leftStore, tabId, async (old) =>
              old !== undefined && old === (await config()).keyOf(tab.url) ? old : undefined,
            );
          }
          if (change.url !== undefined || change.status === "complete") return sweep(tab.windowId);
        },
      ),
    ],
    // Not awaited: events wait for start(), and the one that woke the page may say that the
    // user took a tab out of its group. The sweep must see that.
    start: () => {
      if (!browser.tabs.group) throw new Error(t("noTabGroupsSupport"));
      sweep().catch((error) => reportError(id, "group tabs", error));
    },
    // The groups stay: they are part of the user's tab strip now.
    stop: async () => {
      generation++;
      waiting.clear();
      await queue;
      await Promise.all([groupsStore.remove(), leftStore.remove()]);
    },
  };
}
