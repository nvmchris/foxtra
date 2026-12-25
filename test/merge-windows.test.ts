import { beforeEach, expect, test } from "vitest";
import { boot } from "../src/core/boot";
import { send } from "../src/core/messaging";
import { setEnabled } from "../src/core/state";
import { mergeWindowsFeature } from "../src/features/merge-windows";
import type { PopupAction } from "../src/popup/actions";
import { fakeBrowser } from "./fake-browser";

interface Tab {
  id: number;
  windowId: number;
  index: number;
  pinned: boolean;
  groupId: number;
  incognito: boolean;
}
interface Win {
  id: number;
  type: string;
  incognito: boolean;
}
type Group = { id: number; title: string; color: string; collapsed: boolean };
type Layout = {
  id: number;
  incognito?: boolean;
  tabs: { id: number; pinned?: boolean; groupId?: number }[];
}[];

// A small model of the Firefox behaviour the feature relies on, including the parts it must not trust.
let fake: ReturnType<typeof fakeBrowser>;
let windows: Win[] = [];
let tabs: Tab[] = [];
const groups = new Map<number, Group>();
const failOn = new Set<number>();
let dropGroups = false;
let nextId = 100;
let currentId = 0; // the window the popup belongs to

const inWindow = (windowId: number) =>
  tabs.filter((t) => t.windowId === windowId).sort((a, b) => a.index - b.index);
const order = (windowId: number) => inWindow(windowId).map((t) => t.id);
const tabOf = (id: number) => {
  const tab = tabs.find((t) => t.id === id);
  if (!tab) throw new Error(`No tab with id ${id}`);
  return tab;
};

function moveTab(id: number, windowId: number, index: number) {
  const tab = tabOf(id);
  if (failOn.has(id)) throw new Error("move refused");
  const target = windows.find((w) => w.id === windowId);
  if (!target) throw new Error(`No window ${windowId}`);
  if (target.incognito !== tab.incognito) return; // Firefox skips these silently
  const from = tab.windowId;
  const others = inWindow(windowId).filter((t) => t !== tab);
  const pinnedCount = others.filter((t) => t.pinned).length;
  const at = index < 0 ? others.length : Math.min(index, others.length);
  if (!tab.pinned && at < pinnedCount) return; // unpinned tabs cannot go before pinned ones
  tab.windowId = windowId;
  if (dropGroups && from !== windowId) tab.groupId = -1;
  others.splice(at, 0, tab);
  others.forEach((t, i) => {
    t.index = i;
    t.windowId = windowId;
  });
  const left = inWindow(from);
  left.forEach((t, i) => {
    t.index = i;
  });
  if (from !== windowId && left.length === 0) windows = windows.filter((w) => w.id !== from);
}

const windowApi = {
  async getAll(query: { windowTypes?: string[] } = {}) {
    return structuredClone(
      windows.filter((w) => !query.windowTypes || query.windowTypes.includes(w.type)),
    );
  },
  async getCurrent() {
    const found = windows.find((w) => w.id === currentId);
    if (!found) throw new Error("No current window");
    return structuredClone(found);
  },
  async get(id: number) {
    const found = windows.find((w) => w.id === id);
    if (!found) throw new Error(`No window ${id}`);
    return structuredClone(found);
  },
  async create({ tabId }: { tabId: number }) {
    const id = nextId++;
    windows.push({ id, type: "normal", incognito: false });
    moveTab(tabId, id, 0);
    return { id };
  },
};

const tabApi = {
  async query(query: { windowId?: number; pinned?: boolean }) {
    return structuredClone(
      tabs
        .filter((t) => query.windowId === undefined || t.windowId === query.windowId)
        .filter((t) => query.pinned === undefined || t.pinned === query.pinned)
        .sort((a, b) => a.index - b.index),
    );
  },
  async get(id: number) {
    return structuredClone(tabOf(id));
  },
  async move(ids: number | number[], props: { windowId: number; index?: number }) {
    for (const id of [ids].flat()) moveTab(id, props.windowId, props.index ?? -1);
  },
  async update(id: number, props: { pinned?: boolean }) {
    if (props.pinned !== undefined) tabOf(id).pinned = props.pinned;
  },
  async group(opts: {
    tabIds: number[];
    groupId?: number;
    createProperties?: { windowId: number };
  }) {
    const windowId = opts.createProperties?.windowId;
    if (windowId !== undefined && opts.tabIds.some((id) => tabOf(id).windowId !== windowId)) {
      throw new Error("group windowId mismatch");
    }
    const id = opts.groupId ?? nextId++;
    if (opts.groupId === undefined) {
      groups.set(id, { id, title: "", color: "grey", collapsed: false });
    }
    for (const tabId of opts.tabIds) tabOf(tabId).groupId = id;
    return id;
  },
};

const tabGroupApi = {
  async get(id: number) {
    const group = groups.get(id);
    if (!group) throw new Error(`No group ${id}`);
    return structuredClone(group);
  },
  async update(id: number, props: Partial<Group>) {
    Object.assign(groups.get(id) ?? {}, props);
  },
};

/** Lists `windows` with their tabs; tab ids are kept as given. */
function open(list: Layout) {
  fake = fakeBrowser();
  currentId = list[0]?.id ?? 0;
  windows = [];
  tabs = [];
  groups.clear();
  failOn.clear();
  dropGroups = false;
  for (const w of list) {
    const incognito = w.incognito ?? false;
    windows.push({ id: w.id, type: "normal", incognito });
    for (const [index, t] of w.tabs.entries()) {
      tabs.push({
        id: t.id,
        windowId: w.id,
        index,
        pinned: t.pinned ?? false,
        groupId: t.groupId ?? -1,
        incognito,
      });
    }
  }
  Object.assign(fake.browser, { windows: windowApi, tabs: tabApi, tabGroups: tabGroupApi });
  fake.browser.permissions.granted.add("tabGroups");
}

async function start() {
  await setEnabled("merge-windows", true);
  await boot([mergeWindowsFeature]).settled();
}

const stored = () => fake.browser.storage.session.data["merge-windows.moves"] as unknown[];

beforeEach(() => {
  open([]);
});

test("pinned tabs stay pinned and first, unpinned after, private window untouched", async () => {
  open([
    { id: 1, tabs: [{ id: 11, pinned: true }, { id: 12 }] },
    { id: 2, tabs: [{ id: 21, pinned: true }, { id: 22 }, { id: 23 }] },
    { id: 3, incognito: true, tabs: [{ id: 31 }] },
  ]);
  await start();
  expect(await send("merge-windows/merge", { windowId: 1 })).toEqual({ moved: 3, failed: 0 });
  expect(order(1)).toEqual([11, 21, 12, 22, 23]);
  expect(tabs.filter((t) => t.pinned).map((t) => t.id)).toEqual([11, 21]);
  expect(order(3)).toEqual([31]);
  expect(windows.map((w) => w.id)).toEqual([1, 3]);
});

test("a group that the move drops is recreated with its name and color", async () => {
  open([
    { id: 1, tabs: [{ id: 11 }] },
    { id: 2, tabs: [{ id: 21, groupId: 5 }, { id: 22, groupId: 5 }, { id: 23 }] },
  ]);
  groups.set(5, { id: 5, title: "Work", color: "blue", collapsed: true });
  dropGroups = true;
  await start();
  await send("merge-windows/merge", { windowId: 1 });
  const groupIds = [21, 22].map((id) => tabOf(id).groupId);
  expect(groupIds[0]).not.toBe(-1);
  expect(groupIds[1]).toBe(groupIds[0]);
  expect(groups.get(groupIds[0])).toMatchObject({ title: "Work", color: "blue", collapsed: true });
  expect(tabOf(23).groupId).toBe(-1);
});

test("undo recreates a closed window in its original order, with its group", async () => {
  open([
    { id: 1, tabs: [{ id: 11 }] },
    { id: 2, tabs: [{ id: 21, groupId: 5 }, { id: 22, groupId: 5 }, { id: 23 }] },
  ]);
  groups.set(5, { id: 5, title: "Work", color: "blue", collapsed: false });
  dropGroups = true;
  await start();
  await send("merge-windows/merge", { windowId: 1 });
  expect(windows.map((w) => w.id)).toEqual([1]);
  expect(await send("merge-windows/undo", null)).toEqual({ moved: 3, failed: 0 });
  expect(order(1)).toEqual([11]);
  const restoredWindow = tabOf(21).windowId;
  expect(order(restoredWindow)).toEqual([21, 22, 23]);
  const [g1, g2] = [tabOf(21).groupId, tabOf(22).groupId];
  expect(g1).not.toBe(-1);
  expect(g2).toBe(g1);
  expect(groups.get(g1)).toMatchObject({ title: "Work", color: "blue" });
  expect(stored()).toEqual([]);
});

test("a move that fails halfway loses no tab, and undo returns the moved one", async () => {
  open([
    { id: 1, tabs: [{ id: 11 }] },
    { id: 2, tabs: [{ id: 21 }, { id: 22 }] },
  ]);
  await start();
  failOn.add(22);
  expect(await send("merge-windows/merge", { windowId: 1 })).toEqual({ moved: 1, failed: 1 });
  expect(order(2)).toEqual([22]);
  expect(order(1)).toEqual([11, 21]);
  expect(tabs).toHaveLength(3);
  failOn.clear();
  expect(await send("merge-windows/undo", null)).toEqual({ moved: 1, failed: 0 });
  expect(order(2)).toEqual([21, 22]);
  expect(order(1)).toEqual([11]);
});

test("a tab closed before undo is skipped, the rest still goes back", async () => {
  open([
    { id: 1, tabs: [{ id: 11 }] },
    { id: 2, tabs: [{ id: 21 }, { id: 22 }] },
  ]);
  await start();
  await send("merge-windows/merge", { windowId: 1 });
  tabs = tabs.filter((t) => t.id !== 21);
  expect(await send("merge-windows/undo", null)).toEqual({ moved: 1, failed: 0 });
  expect(stored()).toEqual([]);
  expect(tabs.map((t) => t.id).sort()).toEqual([11, 22]);
});

test("a second merge is undone alone; the first stays recorded", async () => {
  open([
    { id: 1, tabs: [{ id: 11 }] },
    { id: 2, tabs: [{ id: 21 }] },
  ]);
  await start();
  await send("merge-windows/merge", { windowId: 1 });
  windows.push({ id: 3, type: "normal", incognito: false });
  tabs.push({ id: 31, windowId: 3, index: 0, pinned: false, groupId: -1, incognito: false });
  expect(await send("merge-windows/merge", { windowId: 1 })).toEqual({ moved: 1, failed: 0 });
  expect(order(1)).toEqual([11, 21, 31]);
  await send("merge-windows/undo", null);
  expect(order(tabOf(31).windowId)).toEqual([31]); // window 3 closed when emptied, so it is recreated
  expect(order(1)).toEqual([11, 21]);
  expect(stored()).toHaveLength(1);
  await send("merge-windows/undo", null);
  expect(tabOf(21).windowId).not.toBe(1);
  expect(stored()).toEqual([]);
});

test("stopping the feature clears the undo record", async () => {
  open([
    { id: 1, tabs: [{ id: 11 }] },
    { id: 2, tabs: [{ id: 21 }] },
  ]);
  await start();
  await send("merge-windows/merge", { windowId: 1 });
  expect(stored()).toHaveLength(1);
  await mergeWindowsFeature.stop();
  expect(stored()).toBeUndefined();
});

test("refuses messages from page content, private targets and an empty undo", async () => {
  open([
    { id: 1, tabs: [{ id: 11 }] },
    { id: 2, incognito: true, tabs: [{ id: 21 }] },
  ]);
  await start();
  fake.browser.runtime.sender = { tab: { id: 5 } };
  await expect(send("merge-windows/merge", { windowId: 1 })).rejects.toThrow(
    "Only extension pages",
  );
  fake.browser.runtime.sender = {};
  await expect(send("merge-windows/merge", { windowId: 2 })).rejects.toThrow("normal window");
  await expect(send("merge-windows/undo", null)).rejects.toThrow("Nothing to undo");
  expect(order(2)).toEqual([21]);
  expect(order(1)).toEqual([11]);
});

const popupAction = (id: string): PopupAction => {
  const found = (mergeWindowsFeature.popup?.actions ?? []).find((a) => a.id === id);
  if (!found) throw new Error(`No action ${id}`);
  return found;
};

test("the merge action merges into the popup's window and needs a second normal window", async () => {
  open([{ id: 1, tabs: [{ id: 11 }] }]);
  await start();
  expect(await popupAction("merge").available?.()).toEqual({
    ok: false,
    reason: "Only one normal window is open.",
  });
  open([
    { id: 1, tabs: [{ id: 11 }] },
    { id: 2, tabs: [{ id: 21 }, { id: 22 }] },
  ]);
  currentId = 2;
  await start();
  expect(await popupAction("merge").available?.()).toEqual({ ok: true });
  await popupAction("merge").run();
  expect(order(2)).toEqual([21, 22, 11]);
  expect(windows.map((w) => w.id)).toEqual([2]);
});

test("the undo action is unavailable with nothing to undo, and undoes the last merge", async () => {
  open([
    { id: 1, tabs: [{ id: 11 }] },
    { id: 2, tabs: [{ id: 21 }] },
  ]);
  await start();
  expect(await popupAction("undo").available?.()).toEqual({
    ok: false,
    reason: "Nothing to undo.",
  });
  await popupAction("merge").run();
  expect(await popupAction("undo").available?.()).toEqual({ ok: true });
  await popupAction("undo").run();
  expect(order(1)).toEqual([11]);
  expect(order(tabOf(21).windowId)).toEqual([21]);
});

test("a private popup never merges normal windows, and a normal popup never touches private ones", async () => {
  open([
    { id: 1, tabs: [{ id: 11 }] },
    { id: 2, tabs: [{ id: 21 }] },
    { id: 3, incognito: true, tabs: [{ id: 31 }] },
  ]);
  await start();
  await popupAction("merge").run();
  expect(order(1)).toEqual([11, 21]);
  currentId = 3;
  const privateMerge = await popupAction("merge").available?.();
  expect(privateMerge).toMatchObject({ ok: false });
  expect(await popupAction("undo").available?.()).toMatchObject({ ok: false });
  await expect(popupAction("merge").run()).rejects.toThrow("private windows");
  await expect(popupAction("undo").run()).rejects.toThrow("private windows");
  expect(order(1)).toEqual([11, 21]);
  expect(order(3)).toEqual([31]);
});
