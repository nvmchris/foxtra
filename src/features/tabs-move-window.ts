import { reportError } from "../core/errors";
import type { Feature } from "../core/feature";
import { send } from "../core/messaging";
import type { PopupSection } from "../popup/actions";
import { groupOf, type KeptGroup, restoreGroups } from "../shared/regroup";

const UNDO = "tabs-move-window.undo";

interface Saved {
  tabs: { id: number; windowId: number; index: number; pinned: boolean; group?: KeptGroup }[];
}

declare module "../core/messaging" {
  interface Messages {
    "tabs-move-window/move": (data: { windowId: number; target: number | "new" }) => number;
    "tabs-move-window/undo": (data: null) => null;
  }
}

/** Firefox types tab and window ids as optional; the browser always sets them for real tabs. */
type Tab = browser.tabs.Tab & { id: number; windowId: number };
const isTab = (tab: browser.tabs.Tab): tab is Tab =>
  tab.id !== undefined && tab.windowId !== undefined;
const need = (value: number | undefined): number => {
  if (value === undefined) throw new Error("The browser did not return an id.");
  return value;
};

/** Only normal windows of the same privacy as the source are targets (no popups, no mixing). */
export const compatible = (source: browser.windows.Window, win: browser.windows.Window) =>
  win.type === "normal" && win.incognito === source.incognito && win.id !== source.id;

/** Puts one tab into a window (or a new one) and checks that it arrived with its pinned state. */
async function place(tab: Tab, windowId: number | undefined, index: number): Promise<number> {
  let target: number;
  if (windowId === undefined) {
    // A tabId creates the window with only that tab: no blank tab.
    target = need((await browser.windows.create({ tabId: tab.id })).id);
  } else {
    await browser.tabs.move(tab.id, { windowId, index });
    target = windowId;
  }
  const after = await browser.tabs.get(tab.id);
  // tabs.move can fail silently (for example on pinned order), so check where the tab is.
  if (after.windowId !== target) throw new Error("A tab did not move.");
  if (after.pinned !== tab.pinned) await browser.tabs.update(tab.id, { pinned: tab.pinned });
  return target;
}

export async function selectedTabs(windowId: number): Promise<Tab[]> {
  const tabs = await browser.tabs.query({ windowId, highlighted: true });
  return tabs.filter(isTab).sort((a, b) => a.index - b.index);
}

/** Moves the tabs, in their order, to a window or to a new one. Records how to undo it. */
export async function moveTabs(tabs: Tab[], target: number | "new") {
  if (!tabs.length) throw new Error("No tabs are selected.");
  const source = await browser.windows.get(tabs[0].windowId);
  if (source.type !== "normal") throw new Error("Tabs can only be moved from a normal window.");
  let windowId: number | undefined;
  if (target !== "new") {
    const win = await browser.windows.get(target);
    if (!compatible(source, win)) throw new Error("That window cannot take these tabs.");
    windowId = need(win.id);
  }
  const groups = await Promise.all(tabs.map((t) => groupOf(t.groupId)));
  const saved: Saved = {
    tabs: tabs.map((t, i) => {
      // Private titles are never stored, so an undo brings such a group back unnamed.
      const group = groups[i] && source.incognito ? { ...groups[i], title: "" } : groups[i];
      return { id: t.id, windowId: t.windowId, index: t.index, pinned: t.pinned, group };
    }),
  };
  await browser.storage.session.set({ [UNDO]: saved });
  // Pinned tabs go to the pinned part in order; the others are appended in order.
  let pinnedAt =
    windowId === undefined ? 0 : (await browser.tabs.query({ windowId, pinned: true })).length;
  const moved: { tabId: number; group?: KeptGroup }[] = [];
  try {
    for (const [i, tab] of tabs.entries()) {
      const index = tab.pinned ? pinnedAt++ : -1;
      windowId = await place(tab, windowId, index);
      moved.push({ tabId: tab.id, group: groups[i] });
    }
  } finally {
    if (windowId !== undefined) await restoreGroups(moved, windowId);
  }
  return tabs.length;
}

/** Puts every saved tab back where it was; recreates a window that has closed. */
export async function undoMove() {
  const saved = (await browser.storage.session.get(UNDO))[UNDO] as Saved | undefined;
  if (!saved) throw new Error("Nothing to undo.");
  const homes = new Map<number, number>();
  const placed = new Map<number, { tabId: number; group?: KeptGroup }[]>();
  for (const rec of [...saved.tabs].sort((a, b) => a.index - b.index)) {
    const tab = await browser.tabs.get(rec.id).catch(() => undefined);
    if (!tab || !isTab(tab) || tab.windowId === rec.windowId) continue;
    let home = homes.get(rec.windowId) ?? (await windowOpen(rec.windowId));
    if (home === undefined) {
      home = await place(tab, undefined, 0);
    } else {
      const size = (await browser.tabs.query({ windowId: home })).length;
      await place(tab, home, Math.min(rec.index, size));
    }
    homes.set(rec.windowId, home);
    placed.set(home, [...(placed.get(home) ?? []), { tabId: rec.id, group: rec.group }]);
  }
  for (const [windowId, entries] of placed) await restoreGroups(entries, windowId);
  await browser.storage.session.remove(UNDO);
}

async function windowOpen(id: number) {
  return browser.windows.get(id).then(
    () => id,
    () => undefined,
  );
}

async function targetWindows(source: browser.windows.Window) {
  const all = await browser.windows.getAll({ windowTypes: ["normal"] });
  return all.filter((win) => compatible(source, win));
}

// Move and undo run one after another, so that neither overwrites the other's undo record.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(task: () => Promise<T>): Promise<T> => {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
};

const section: PopupSection = {
  title: "Move selected tabs",
  render(el) {
    const doc = el.ownerDocument;
    const select = doc.createElement("select");
    const label = doc.createElement("label");
    label.append("Target window ", select);
    const move = doc.createElement("button");
    move.type = "button";
    move.textContent = "Move selected tabs";
    const undo = doc.createElement("button");
    undo.type = "button";
    undo.textContent = "Undo last move";
    const note = doc.createElement("p");
    note.className = "status";
    note.setAttribute("aria-live", "polite");
    el.append(label, move, undo, note);

    const fill = async () => {
      const source = await browser.windows.getCurrent();
      const wins = await targetWindows(source);
      const options = [
        new Option("New window", "new"),
        ...wins.map((w, i) => new Option(`Window ${i + 1}`, String(w.id))),
      ];
      select.replaceChildren(...options);
    };
    const fail = (action: string, error: unknown, text: string) => {
      note.textContent = text;
      return reportError("tabs-move-window", action, error);
    };
    fill().catch((error) => fail("list the windows", error, "Could not list the windows."));

    // A second click would pick up whatever tab became active meanwhile.
    let busy = false;
    move.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      note.textContent = "Moving...";
      try {
        // In the background: the popup closes as soon as another window takes the focus.
        const count = await send("tabs-move-window/move", {
          windowId: (await browser.windows.getCurrent()).id as number,
          target: select.value === "new" ? "new" : Number(select.value),
        });
        note.textContent = `Moved ${count} tab${count === 1 ? "" : "s"}.`;
        await fill();
      } catch (error) {
        await fail("move the tabs", error, "Could not move all the tabs. Undo restores them.");
      } finally {
        busy = false;
      }
    });
    undo.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      note.textContent = "Undoing...";
      try {
        await send("tabs-move-window/undo", null);
        note.textContent = "Restored the tabs.";
        await fill();
      } catch (error) {
        await fail("undo the move", error, "Nothing to undo.");
      } finally {
        busy = false;
      }
    });
  },
};

export const tabsMoveWindow: Feature = {
  id: "tabs-move-window",
  name: "Move tabs between windows",
  description: "Moves the selected tabs to a new or another normal window from the toolbar popup.",
  category: "tabs",
  permissions: ["tabGroups"],
  popup: { section },
  messages: {
    "tabs-move-window/move": async ({ windowId, target }, sender) => {
      if (sender.tab) throw new Error("Only extension pages can move tabs");
      return serial(async () => moveTabs(await selectedTabs(windowId), target));
    },
    "tabs-move-window/undo": async (_data, sender) => {
      if (sender.tab) throw new Error("Only extension pages can move tabs");
      await serial(undoMove);
      return null;
    },
  },
  start() {},
  stop() {
    return browser.storage.session.remove(UNDO);
  },
};
