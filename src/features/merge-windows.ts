import type { Feature } from "../core/feature";
import { send } from "../core/messaging";
import type { Availability, PopupAction } from "../popup/actions";
import { plural, t } from "../shared/i18n";
import { groupOf, type KeptGroup, restoreGroups } from "../shared/regroup";

// Undo records, one per moved tab, newest batch last. storage.session: tab ids mean nothing after a browser restart.
const KEY = "merge-windows.moves";

// The browser typings make these optional; every tab and window we act on has them.
type KnownTab = browser.tabs.Tab & { id: number; index: number };
type KnownWindow = browser.windows.Window & { id: number };

const windowExists = (id: number) =>
  browser.windows.get(id).then(
    () => true,
    () => false,
  );

interface Move {
  batch: number;
  tabId: number;
  fromWindowId: number;
  fromIndex: number;
  pinned: boolean;
  group?: KeptGroup;
}

export interface MergeReport {
  moved: number;
  failed: number;
}

declare module "../core/messaging" {
  interface Messages {
    "merge-windows/merge": (data: { windowId: number }) => Promise<MergeReport>;
    "merge-windows/undo": (data: null) => Promise<MergeReport>;
  }
}

const readMoves = async (): Promise<Move[]> =>
  ((await browser.storage.session.get(KEY))[KEY] ?? []) as Move[];
const writeMoves = (moves: Move[]) => browser.storage.session.set({ [KEY]: moves });

// Merge and undo read and write the same record, so they run one after another.
let queue: Promise<unknown> = Promise.resolve();
const exclusive = <T>(task: () => Promise<T>): Promise<T> => {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
};

/** Normal windows only: private and other window types are never touched. */
async function normalWindows() {
  const windows = await browser.windows.getAll({ windowTypes: ["normal"] });
  return windows.filter((w) => w.type === "normal" && !w.incognito);
}

export async function mergeWindows(targetId: number): Promise<MergeReport> {
  const target = await browser.windows.get(targetId);
  if (target.type !== "normal" || target.incognito) {
    throw new Error("The target must be a normal window");
  }
  const windows = (await normalWindows()).filter(
    (w): w is KnownWindow => w.id !== undefined && w.id !== targetId,
  );
  if (!windows.length) return { moved: 0, failed: 0 };

  const moves = await readMoves();
  const batch = Math.max(0, ...moves.map((m) => m.batch)) + 1;
  let pinnedAt = (await browser.tabs.query({ windowId: targetId, pinned: true })).length;
  const report: MergeReport = { moved: 0, failed: 0 };

  for (const source of windows) {
    const tabs = (await browser.tabs.query({ windowId: source.id }))
      .filter((t): t is KnownTab => t.id !== undefined && t.index !== undefined && !t.incognito)
      .sort((a, b) => a.index - b.index);
    // Pinned first, so they keep their order at the front of the target.
    const ordered = [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)];
    const grouped: { tabId: number; group?: KeptGroup }[] = [];
    for (const tab of ordered) {
      const move: Move = {
        batch,
        tabId: tab.id,
        fromWindowId: source.id,
        fromIndex: tab.index,
        pinned: tab.pinned,
        group: await groupOf(tab.groupId),
      };
      try {
        await browser.tabs.move(tab.id, { windowId: targetId, index: tab.pinned ? pinnedAt : -1 });
        if (tab.pinned) pinnedAt++;
        const after = await browser.tabs.get(tab.id);
        if (after.windowId !== targetId) throw new Error(`Tab ${tab.id} did not move`);
        if (after.pinned !== tab.pinned) await browser.tabs.update(tab.id, { pinned: tab.pinned });
      } catch {
        report.failed++;
        continue;
      }
      // Recorded per tab, right after its move, so a failure later leaves a correct undo.
      await writeMoves([...(await readMoves()), move]);
      grouped.push({ tabId: tab.id, group: move.group });
      report.moved++;
    }
    await restoreGroups(grouped, targetId);
  }
  return report;
}

export async function undoMerge(): Promise<MergeReport> {
  const moves = await readMoves();
  if (!moves.length) throw new Error(t("nothingToUndo"));
  const top = Math.max(...moves.map((m) => m.batch));
  const todo = moves
    .filter((m) => m.batch === top)
    .sort((a, b) => a.fromWindowId - b.fromWindowId || a.fromIndex - b.fromIndex);
  const report: MergeReport = { moved: 0, failed: 0 };
  const forget = async (tabId: number) =>
    writeMoves((await readMoves()).filter((m) => m.tabId !== tabId));

  // One window per old window, so the tabs of a closed window come back together.
  const restored = new Map<number, number>(); // old window id -> window to use now
  const placed = new Map<number, { tabId: number; group?: KeptGroup }[]>(); // per window
  const place = (windowId: number, tabId: number, group?: KeptGroup) =>
    placed.set(windowId, [...(placed.get(windowId) ?? []), { tabId, group }]);
  for (const move of todo) {
    const { tabId, fromWindowId, fromIndex, pinned, group } = move;
    try {
      await browser.tabs.get(tabId);
    } catch {
      await forget(tabId); // closed since the merge: nothing left to move
      continue;
    }
    try {
      let windowId = restored.get(fromWindowId);
      if (windowId === undefined && (await windowExists(fromWindowId))) windowId = fromWindowId;
      if (windowId === undefined) {
        // The window closed when its last tab left: the first tab opens a new one.
        const created = await browser.windows.create({ tabId });
        if (created.id === undefined) throw new Error("Firefox did not create a window");
        windowId = created.id;
      } else {
        await browser.tabs.move(tabId, { windowId, index: fromIndex });
      }
      restored.set(fromWindowId, windowId);
      const after = await browser.tabs.get(tabId);
      if (after.pinned !== pinned) await browser.tabs.update(tabId, { pinned });
      place(windowId, tabId, group);
      await forget(tabId);
      report.moved++;
    } catch {
      report.failed++;
    }
  }
  for (const [windowId, entries] of placed) await restoreGroups(entries, windowId);
  return report;
}

const fromNormalWindow = () => t("mergeNotPrivate");

/** The popup's own window, checked to be a normal one. Private popups get no merge. */
async function popupWindow(): Promise<Availability & { windowId?: number }> {
  const win = await browser.windows.getCurrent();
  if (win.type !== "normal" || win.incognito || win.id === undefined) {
    return { ok: false, reason: fromNormalWindow() };
  }
  return { ok: true, windowId: win.id };
}

const report = ({ moved, failed }: MergeReport) =>
  failed ? plural("mergedPartly", moved, moved, failed) : plural("mergedAll", moved, moved);

const mergeAction: PopupAction = {
  id: "merge",
  get label() {
    return t("mergeAll");
  },
  async available() {
    const current = await popupWindow();
    if (!current.ok) return current;
    const others = (await normalWindows()).filter((w) => w.id !== current.windowId);
    return others.length ? { ok: true } : { ok: false, reason: t("mergeOnlyOne") };
  },
  async run() {
    const current = await popupWindow();
    if (!current.ok || current.windowId === undefined)
      throw new Error(current.ok ? t("mergeNoWindow") : current.reason);
    return report(await send("merge-windows/merge", { windowId: current.windowId }));
  },
};

const undoAction: PopupAction = {
  id: "undo",
  get label() {
    return t("mergeUndo");
  },
  async available() {
    const current = await popupWindow();
    if (!current.ok) return current;
    return (await readMoves()).length
      ? { ok: true }
      : { ok: false, reason: t("nothingToUndoSentence") };
  },
  async run() {
    const current = await popupWindow();
    if (!current.ok) throw new Error(current.reason);
    return report(await send("merge-windows/undo", null));
  },
};

export const mergeWindowsFeature: Feature = {
  id: "merge-windows",
  get name() {
    return t("mergeWindowsName");
  },
  get description() {
    return t("mergeWindowsDescription");
  },
  category: "tabs",
  permissions: ["tabGroups"],
  popup: { actions: [mergeAction, undoAction] },
  messages: {
    "merge-windows/merge": (data, sender) => {
      if (sender.tab) throw new Error("Only extension pages can merge windows");
      if (!Number.isInteger(data?.windowId)) throw new TypeError("windowId must be a window id");
      return exclusive(() => mergeWindows(data.windowId));
    },
    "merge-windows/undo": (_data, sender) => {
      if (sender.tab) throw new Error("Only extension pages can undo a merge");
      return exclusive(() => undoMerge());
    },
  },
  start() {},
  async stop() {
    await exclusive(() => browser.storage.session.remove(KEY));
  },
};
