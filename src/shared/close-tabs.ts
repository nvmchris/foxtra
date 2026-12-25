// Closing several tabs in a way that can be undone. Records live in storage.session.
// shortcut: undo lasts until Firefox closes; move to storage.local if it must survive that.
import { protectionState, splitByProtection } from "./tab-protection";

/** Where a tab is opened again. Needs the `cookies` permission for containers. */
export interface SavedTab {
  url: string;
  title?: string;
  cookieStoreId?: string;
  windowId?: number;
  index?: number;
  pinned?: boolean;
}

export const savedTab = ({
  url,
  title,
  cookieStoreId,
  windowId,
  index,
  pinned,
}: browser.tabs.Tab) => ({
  url: url as string,
  title,
  cookieStoreId,
  windowId,
  index,
  pinned,
});

/** Opens a saved tab in the background, never in a private window. */
export async function openTab(saved: SavedTab, options: { discarded?: boolean } = {}) {
  const all = await browser.windows.getAll({ windowTypes: ["normal"] });
  const windows = all.filter((win) => !win.incognito);
  const same = windows.find((win) => win.id === saved.windowId);
  const target = same ?? windows.find((win) => win.focused) ?? windows[0];
  const { url, title, cookieStoreId } = saved;
  const open = async (store?: string) => {
    if (!target) return browser.windows.create({ url, cookieStoreId: store });
    return browser.tabs.create({
      url,
      windowId: target.id,
      cookieStoreId: store,
      active: false,
      ...(saved.pinned && { pinned: true }),
      ...(same && saved.index !== undefined && { index: saved.index }),
      // Firefox takes a title only for a tab that is not loaded yet.
      ...(options.discarded && { discarded: true, title }),
    });
  };
  try {
    await open(cookieStoreId);
  } catch (error) {
    // The container was deleted meanwhile: the page is still worth having.
    if (!/cookie ?store/i.test(String(error))) throw error;
    await open();
  }
}

/** The tabs a bulk close may take: nothing protected, nothing private. */
export async function closableTabs(tabs: browser.tabs.Tab[]) {
  const { allowed } = splitByProtection(tabs, "close", "auto", await protectionState(tabs));
  return allowed.filter((tab) => !tab.incognito);
}

// One change at a time, so that no undo record gets lost.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(task: () => Promise<T>): Promise<T> => {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
};

export const closedTabs = async (key: string) =>
  ((await browser.storage.session.get(key))[key] ?? []) as SavedTab[];
const store = (key: string, tabs: SavedTab[]) => browser.storage.session.set({ [key]: tabs });

/** Closes those of `ids` that are still allowed, records them first and returns their number. */
export const closeTabs = (key: string, ids: readonly number[]) =>
  serial(async () => {
    const tabs = await browser.tabs.query({});
    const allowed = await closableTabs(tabs.filter((tab) => ids.includes(tab.id as number)));
    const before = await closedTabs(key);
    const records = allowed.map(savedTab);
    await store(key, [...before, ...records]);
    const failed = new Set<number>();
    for (const [i, tab] of allowed.entries()) {
      await browser.tabs.remove(tab.id as number).catch(() => failed.add(i));
    }
    if (failed.size) await store(key, [...before, ...records.filter((_, i) => !failed.has(i))]);
    return allowed.length - failed.size;
  });

/** Opens the recorded tabs again. A tab that fails stays recorded. Returns how many opened. */
export const reopenTabs = (key: string) =>
  serial(async () => {
    const records = await closedTabs(key);
    const left = [...records].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    let opened = 0;
    for (const record of [...left]) {
      try {
        await openTab(record, { discarded: true });
      } catch (error) {
        console.error("Could not reopen a tab", error);
        continue;
      }
      opened++;
      left.splice(left.indexOf(record), 1);
      await store(key, left);
    }
    return opened;
  });
