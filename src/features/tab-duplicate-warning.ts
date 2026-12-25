import { type Feature, on } from "../core/feature";
import { getSetting } from "../core/settings";
import { isAllowed, siteRulesSetting } from "../core/site-rules";
import { findExistingDuplicate } from "../shared/duplicate-tabs";

const ID = "tab-duplicate-warning";
// Ids of new tabs that have not shown a web page yet. In storage.session: it survives suspension.
const NEW = `${ID}.new`;
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(task: () => Promise<T>): Promise<T> => {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
};
const readNew = async () => ((await browser.storage.session.get(NEW))[NEW] ?? []) as number[];

/** Adds or removes a new tab; says whether it was there. */
const track = (id: number, add: boolean) =>
  serial(async () => {
    const ids = await readNew();
    const had = ids.includes(id);
    if (had !== add) {
      const next = add ? [...ids, id] : ids.filter((other) => other !== id);
      await browser.storage.session.set({ [NEW]: next });
    }
    return had;
  });

async function check(tab: browser.tabs.Tab) {
  if (!isAllowed(tab.url as string, await getSetting(siteRulesSetting(ID)))) return;
  const open = (await browser.tabs.query({})) as browser.tabs.Tab[];
  const other = findExistingDuplicate(tab, open, { ignoreFragment: false });
  if (!other) return;
  await browser.notifications.create(`${ID}:${other.id}`, {
    type: "basic",
    title: "This page is already open",
    message: "Click to switch to the tab that has it.",
  });
}

export const tabDuplicateWarning: Feature = {
  id: ID,
  name: "Warn about duplicate tabs",
  description:
    "Shows a notification when a new tab opens a page that is already open. Click it to switch to that tab. No tab is closed. Private windows are left out.",
  category: "tabs",
  permissions: ["tabs", "cookies", "notifications"],
  siteRules: true,
  listeners: [
    on(
      () => browser.tabs.onCreated,
      (tab: browser.tabs.Tab) => {
        // Unloaded tabs come from a session restore or a reopen: the user did not just open them.
        if (tab.id !== undefined && !tab.incognito && !tab.discarded) return track(tab.id, true);
      },
    ),
    on(
      () => browser.tabs.onUpdated,
      async (tabId: number, change: { url?: string }, tab: browser.tabs.Tab) => {
        // about:newtab and about:blank come first; wait for the first web page.
        if (!change.url?.startsWith("http")) return;
        if (await track(tabId, false)) await check(tab);
      },
    ),
    on(
      () => browser.tabs.onRemoved,
      (tabId: number) => track(tabId, false),
    ),
    on(
      () => browser.notifications?.onClicked,
      async (id: string) => {
        if (!id.startsWith(`${ID}:`)) return;
        const tab = await browser.tabs.get(Number(id.slice(ID.length + 1))).catch(() => undefined);
        if (!tab) return;
        await browser.tabs.update(tab.id as number, { active: true });
        await browser.windows.update(tab.windowId as number, { focused: true });
        await browser.notifications.clear(id);
      },
    ),
  ],
  start: () => {},
  stop: () => serial(() => browser.storage.session.remove(NEW)),
};
