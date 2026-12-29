import type { Feature } from "../core/feature";
import { send } from "../core/messaging";
import type { PopupAction } from "../popup/actions";
import { restoreOrder, sortTabs, type TabSortKey } from "../shared/sort-tabs";

declare module "../core/messaging" {
  interface Messages {
    "tab-sort/sort": (data: { windowId: number; by: TabSortKey }) => SortReport;
    "tab-sort/undo": (data: { windowId: number }) => SortReport;
  }
}

export interface SortReport {
  moved: number;
  /** Tabs that closed while sorting, so they could not be moved. */
  skipped: number;
}

/** storage.session: the last order per window, as [tabId, index] pairs, before the last sort. */
const KEY = "tab-sort.saved";
const KEYS: readonly TabSortKey[] = ["title", "domain", "lastUse"];

type Tab = browser.tabs.Tab & { id: number; index: number };

async function windowTabs(windowId: number): Promise<Tab[]> {
  const tabs = (await browser.tabs.query({ windowId })).filter(
    (tab): tab is Tab => tab.id !== undefined,
  );
  return tabs.sort((a, b) => a.index - b.index);
}

async function readSaved(): Promise<Record<string, [number, number][]>> {
  return (await browser.storage.session.get(KEY))[KEY] ?? {};
}

/** Longest run of values that already increase, as indices into `values`. */
function increasingRun(values: number[]): Set<number> {
  const length = values.map(() => 1);
  const before = values.map(() => -1);
  let end = -1;
  values.forEach((value, i) => {
    for (let j = 0; j < i; j++) {
      if (values[j] < value && length[j] + 1 > length[i]) {
        length[i] = length[j] + 1;
        before[i] = j;
      }
    }
    if (end < 0 || length[i] > length[end]) end = i;
  });
  const run = new Set<number>();
  for (let i = end; i >= 0; i = before[i]) run.add(i);
  return run;
}

/** Unpinned tab ids that must move to reach `target`; the others already keep their relative order. */
export function tabsToMove(
  current: readonly { id: number; pinned?: boolean }[],
  target: readonly number[],
): number[] {
  const position = new Map(current.map((tab, i) => [tab.id, i]));
  const pinned = new Set(current.filter((tab) => tab.pinned).map((tab) => tab.id));
  const movable = target.filter((id) => position.has(id) && !pinned.has(id));
  const run = increasingRun(movable.map((id) => position.get(id) ?? 0));
  return movable.filter((_, i) => !run.has(i));
}

const grouped = (tab: Tab) => (tab.groupId ?? -1) >= 0;

/**
 * Puts the tabs of a window into `target` order by moving only `tabsToMove` tabs. In a window
 * with tab groups, grouped tabs are never moved, so that no group changes or disappears. Each
 * moved tab is placed after its nearest open predecessor, reading the window again before every move, so
 * tabs that open or close meanwhile do not spoil the result.
 */
export async function arrangeTabs(
  windowId: number,
  target: readonly number[],
): Promise<SortReport> {
  const first = await windowTabs(windowId);
  const loose = new Set(first.filter((tab) => !tab.pinned && !grouped(tab)).map((tab) => tab.id));
  // Around groups every loose tab has to be checked: the shortest set of moves ignores them.
  const movers = first.some(grouped)
    ? target.filter((id) => loose.has(id))
    : tabsToMove(first, target);
  let moved = 0;
  let skipped = 0;
  for (const id of movers) {
    // Read again after each move: a tab that opened in between shifts the indices.
    for (let attempt = 0; attempt < 3; attempt++) {
      const now = await windowTabs(windowId);
      const at = now.findIndex((tab) => tab.id === id);
      if (at < 0) {
        skipped++;
        break;
      }
      const ids = now.map((tab) => tab.id);
      let before = -1;
      for (let j = target.indexOf(id) - 1; j >= 0 && before < 0; j--) {
        before = ids.indexOf(target[j]);
      }
      // Never into the middle of a group: go behind its last tab.
      const group = before < 0 ? undefined : now[before];
      if (group && grouped(group)) {
        before = now.findLastIndex((tab) => tab.groupId === group.groupId);
      }
      // Pinned tabs always stay in front.
      const leading = now.filter((tab) => tab.pinned).length;
      // Moving a tab from before its predecessor shifts the predecessor left by one.
      const dest = before < 0 ? leading : before + (at < before ? 0 : 1);
      if (dest === at) break;
      try {
        await browser.tabs.move(id, { windowId, index: dest });
        moved++;
        // Firefox may let a tab moved next to a group join it. Leave it at once, or the
        // tabs placed after this one would follow it into the group.
        if ((await windowTabs(windowId)).some((tab) => tab.id === id && grouped(tab))) {
          await browser.tabs.ungroup(id);
        }
      } catch {
        skipped++; // Closed between the read and the move.
        break;
      }
    }
  }
  return { moved, skipped };
}

/** Sorts the tabs of one window and keeps the previous order for `undoSort`. */
export async function sortWindow(windowId: number, by: TabSortKey): Promise<SortReport> {
  const tabs = await windowTabs(windowId);
  const saved = await readSaved();
  saved[windowId] = tabs.map((tab) => [tab.id, tab.index]);
  await browser.storage.session.set({ [KEY]: saved }); // Before the first move.
  const order = sortTabs(tabs, by);
  const fixed = new Set(tabs.filter(grouped).map((tab) => tab.id));
  return arrangeTabs(
    windowId,
    order.filter((id) => !fixed.has(id)),
  );
}

/** Puts the tabs of one window back into the order saved by the last sort. */
export async function undoSort(windowId: number): Promise<SortReport> {
  const saved = (await readSaved())[windowId];
  if (!saved) throw new Error("Nothing to undo in this window.");
  const savedIds = [...saved].sort((a, b) => a[1] - b[1]).map(([id]) => id);
  const open = await windowTabs(windowId);
  const openIds = open.map((tab) => tab.id);
  const known = new Set(savedIds);
  // Tabs opened since the sort have no saved place; they go last.
  const target = [
    ...restoreOrder(savedIds, new Set(openIds)),
    ...openIds.filter((id) => !known.has(id)),
  ];
  return arrangeTabs(windowId, target);
}

// Sort and undo run one after another, so that two clicks cannot interleave their moves.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(run: () => Promise<T>): Promise<T> => {
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
};

/** The window the popup was opened from. */
async function popupWindow(): Promise<number> {
  const { id } = await browser.windows.getCurrent();
  if (id === undefined) throw new Error("No window to sort.");
  return id;
}

const sortAction = (by: TabSortKey, label: string): PopupAction => ({
  id: `tab-sort-${by}`,
  label,
  run: async () => {
    await send("tab-sort/sort", { windowId: await popupWindow(), by });
  },
});

const undoAction: PopupAction = {
  id: "tab-sort-undo",
  label: "Restore previous order",
  run: async () => {
    await send("tab-sort/undo", { windowId: await popupWindow() });
  },
  available: async () => {
    const saved = await readSaved();
    return (await popupWindow()) in saved
      ? { ok: true }
      : { ok: false, reason: "Nothing to restore yet: sort this window first." };
  },
};

export const tabSort: Feature = {
  id: "tab-sort",
  name: "Sort tabs",
  description:
    "Sorts the tabs of the current window by title, domain or last use. Pinned tabs stay in front, tab groups are not changed, and the previous order can be restored.",
  category: "tabs",
  permissions: ["tabs"],
  popup: {
    actions: [
      sortAction("title", "Sort by title"),
      sortAction("domain", "Sort by domain"),
      sortAction("lastUse", "Sort by last use"),
      undoAction,
    ],
  },
  messages: {
    "tab-sort/sort": ({ windowId, by }, sender) => {
      if (sender.tab) throw new Error("Only extension pages can sort tabs");
      if (!Number.isInteger(windowId) || !KEYS.includes(by)) throw new Error("Bad sort request.");
      return serial(() => sortWindow(windowId, by));
    },
    "tab-sort/undo": ({ windowId }, sender) => {
      if (sender.tab) throw new Error("Only extension pages can sort tabs");
      if (!Number.isInteger(windowId)) throw new Error("Bad undo request.");
      return serial(() => undoSort(windowId));
    },
  },
  start() {},
  async stop() {
    await browser.storage.session.remove(KEY);
  },
};
