import { beforeEach, expect, test, vi } from "vitest";
import { moveTabs, selectedTabs, undoMove } from "../src/features/tabs-move-window";
import { fakeBrowser } from "./fake-browser";

interface Win {
  id: number;
  type: string;
  incognito: boolean;
}
interface Tab {
  id: number;
  windowId: number;
  pinned: boolean;
  highlighted: boolean;
  groupId?: number;
}

let wins: Win[];
let order: Tab[];
let nextId: number;
let current: number;
let block: number | undefined; // a tab that tabs.move refuses to move (silent failure)
const tabsCreate = vi.fn();

const indexOf = (t: Tab) => order.filter((o) => o.windowId === t.windowId).indexOf(t);
const view = (t: Tab) => ({ ...t, index: indexOf(t) });
const winOf = (id: number) => {
  const win = wins.find((w) => w.id === id);
  if (!win) throw new Error("No such window");
  return win;
};

function setup() {
  const { browser } = fakeBrowser();
  const api = {
    windows: {
      get: async (id: number) => ({ ...winOf(id) }),
      getCurrent: async () => ({ ...winOf(current) }),
      getAll: async ({ windowTypes }: { windowTypes: string[] }) =>
        wins.filter((w) => windowTypes.includes(w.type)).map((w) => ({ ...w })),
      create: async ({ tabId }: { tabId: number }) => {
        const win = { id: nextId++, type: "normal", incognito: false };
        wins.push(win);
        const from = order.find((o) => o.id === tabId);
        if (!from) throw new Error("No such tab");
        from.windowId = win.id;
        return { ...win, id: win.id };
      },
    },
    tabs: {
      create: tabsCreate,
      query: async (q: {
        currentWindow?: boolean;
        highlighted?: boolean;
        windowId?: number;
        pinned?: boolean;
      }) =>
        order
          .filter(
            (t) =>
              (!q.currentWindow || t.windowId === current) &&
              (!q.highlighted || t.highlighted) &&
              (q.windowId === undefined || t.windowId === q.windowId) &&
              (q.pinned === undefined || t.pinned === q.pinned),
          )
          .map(view),
      get: async (id: number) => {
        const t = order.find((o) => o.id === id);
        if (!t) throw new Error("No such tab");
        return view(t);
      },
      update: async (id: number, props: { pinned?: boolean }) => {
        const t = order.find((o) => o.id === id);
        if (t && props.pinned !== undefined) t.pinned = props.pinned;
      },
      move: async (id: number, { windowId, index }: { windowId: number; index: number }) => {
        const t = order.find((o) => o.id === id);
        if (!t) throw new Error("No such tab");
        if (block === id) return; // silent failure, as Firefox does for pinned order
        const from = t.windowId;
        order = order.filter((o) => o !== t);
        t.windowId = windowId;
        const same = order.filter((o) => o.windowId === windowId);
        const at = index < 0 || index >= same.length ? undefined : same[index];
        if (at) order.splice(order.indexOf(at), 0, t);
        else if (same.length) order.splice(order.indexOf(same[same.length - 1]) + 1, 0, t);
        else order.push(t);
        // Firefox closes a window when its last tab leaves.
        if (!order.some((o) => o.windowId === from)) wins = wins.filter((w) => w.id !== from);
      },
    },
  };
  Object.assign(browser, api);
}

beforeEach(() => {
  tabsCreate.mockClear();
  block = undefined;
  nextId = 100;
  current = 1;
  wins = [
    { id: 1, type: "normal", incognito: false },
    { id: 2, type: "normal", incognito: false },
    { id: 3, type: "normal", incognito: true },
    { id: 4, type: "popup", incognito: false },
  ];
  order = [
    { id: 10, windowId: 1, pinned: true, highlighted: false },
    { id: 11, windowId: 1, pinned: false, highlighted: false },
    { id: 12, windowId: 1, pinned: false, highlighted: true },
    { id: 13, windowId: 1, pinned: false, highlighted: false },
    { id: 14, windowId: 1, pinned: false, highlighted: true },
    { id: 20, windowId: 2, pinned: false, highlighted: false },
    { id: 21, windowId: 2, pinned: false, highlighted: true },
    { id: 30, windowId: 3, pinned: false, highlighted: true },
  ];
  setup();
});

const inWindow = (windowId: number) =>
  order.filter((o) => o.windowId === windowId).map((o) => o.id);

test("selected tabs are the highlighted ones of the current window, in order", async () => {
  expect((await selectedTabs(current)).map((t) => t.id)).toEqual([12, 14]);
});

test("normal tabs can go to a normal window but not to a private one", async () => {
  await expect(moveTabs(await selectedTabs(current), 3)).rejects.toThrow("cannot take these tabs");
  await moveTabs(await selectedTabs(current), 2);
  expect(inWindow(2)).toEqual([20, 21, 12, 14]);
});

test("private tabs can go to a private window, not to a normal one", async () => {
  current = 3;
  wins.push({ id: 5, type: "normal", incognito: true });
  await expect(moveTabs(await selectedTabs(current), 2)).rejects.toThrow("cannot take these tabs");
  await moveTabs(await selectedTabs(current), 5);
  expect(inWindow(5)).toEqual([30]);
});

test("popup windows are never a target", async () => {
  await expect(moveTabs(await selectedTabs(current), 4)).rejects.toThrow("cannot take these tabs");
});

test("moving to a new window keeps the order and creates no blank tab", async () => {
  await moveTabs(await selectedTabs(current), "new");
  const created = order.filter((o) => o.id === 12 || o.id === 14);
  expect(new Set(created.map((o) => o.windowId)).size).toBe(1);
  expect(created.map((o) => o.id)).toEqual([12, 14]);
  expect(inWindow(created[0].windowId)).toEqual([12, 14]);
  expect(tabsCreate).not.toHaveBeenCalled();
});

test("pinned tabs stay pinned and go before the unpinned ones", async () => {
  // Select the pinned tab too: current window holds 10 (pinned) and the highlighted ones.
  for (const id of [10, 11]) {
    const tab = order.find((o) => o.id === id);
    if (tab) tab.highlighted = true;
  }
  await moveTabs(await selectedTabs(current), 2);
  expect(inWindow(2)).toEqual([10, 20, 21, 11, 12, 14]);
  expect(inWindow(2).indexOf(10)).toBe(0);
  expect(order.find((o) => o.id === 10)?.pinned).toBe(true);
  expect(order.find((o) => o.id === 11)?.pinned).toBe(false);
});

test("a tab that Firefox does not move is reported as an error", async () => {
  block = 12;
  await expect(moveTabs(await selectedTabs(current), 2)).rejects.toThrow("A tab did not move.");
});

test("moving every tab of a window closes the window and undo recreates it", async () => {
  const all = order.filter((o) => o.windowId === 1);
  for (const t of all) t.highlighted = true;
  await moveTabs(await selectedTabs(current), 2);
  expect(wins.some((w) => w.id === 1)).toBe(false);
  await undoMove();
  const back = order.filter((o) => [10, 11, 12, 13, 14].includes(o.id));
  expect(new Set(back.map((o) => o.windowId)).size).toBe(1);
  expect(back.map((o) => o.id)).toEqual([10, 11, 12, 13, 14]);
  expect(back[0].pinned).toBe(true);
});

test("undo returns each tab to its original window and index", async () => {
  await moveTabs(await selectedTabs(current), 2);
  expect(inWindow(1)).toEqual([10, 11, 13]);
  await undoMove();
  expect(inWindow(1)).toEqual([10, 11, 12, 13, 14]);
  expect(inWindow(2)).toEqual([20, 21]);
});

test("moved tabs stay in their group, and undo puts them back into it", async () => {
  const groups = new Map([[5, { id: 5, title: "Work", color: "blue", collapsed: false }]]);
  let next = 6;
  for (const t of order) if (t.id === 12 || t.id === 14) t.groupId = 5;
  Object.assign(browser, {
    tabGroups: {
      get: async (id: number) => groups.get(id),
      update: async (id: number, props: object) =>
        groups.set(id, { ...groups.get(id), ...props } as never),
    },
  });
  Object.assign(browser.tabs, {
    group: async ({ tabIds, groupId }: { tabIds: number[]; groupId?: number }) => {
      const id = groupId ?? next++;
      if (groupId === undefined) groups.set(id, { id } as never);
      for (const t of order) if (tabIds.includes(t.id)) t.groupId = id;
      return id;
    },
  });
  const move = browser.tabs.move;
  Object.assign(browser.tabs, {
    // Leaving the window leaves the group.
    move: async (id: number, to: { windowId: number; index: number }) => {
      const t = order.find((o) => o.id === id);
      if (t) t.groupId = -1;
      return move(id, to);
    },
  });
  const groupTitles = () =>
    order.filter((o) => o.id === 12 || o.id === 14).map((o) => groups.get(o.groupId ?? -1)?.title);
  await moveTabs(await selectedTabs(current), 2);
  expect(groupTitles()).toEqual(["Work", "Work"]);
  await undoMove();
  expect(groupTitles()).toEqual(["Work", "Work"]);
  expect(inWindow(1)).toEqual([10, 11, 12, 13, 14]);
});

test("undo without a recorded move says so", async () => {
  await expect(undoMove()).rejects.toThrow("Nothing to undo.");
});
