import { beforeEach, expect, test, vi } from "vitest";
import { tabGroupsMerge } from "../src/features/tab-groups-merge";
import { fakeBrowser } from "./fake-browser";

type Tab = { id: number; windowId: number; index: number; groupId: number; incognito: boolean };

let tabs: Tab[];
let groups: { id: number; windowId: number; title: string; color: string; collapsed: boolean }[];
const update = vi.fn(async (_id: number, _info: object) => {});

const of = (id: number) => tabs.find((t) => t.id === id) as Tab;
const tab = (id: number, windowId: number, index: number, groupId: number): Tab => ({
  id,
  windowId,
  index,
  groupId,
  incognito: false,
});

beforeEach(() => {
  const fake = fakeBrowser();
  update.mockClear();
  tabs = [tab(1, 1, 0, 10), tab(2, 2, 0, 20)];
  const group = (id: number, windowId: number) => ({
    id,
    windowId,
    title: "Work",
    color: "red",
    collapsed: false,
  });
  groups = [group(10, 1), group(20, 2)];
  Object.assign(fake.browser, {
    tabGroups: {
      query: async () => groups,
      get: async (id: number) => groups.find((g) => g.id === id),
      update,
    },
    windows: {
      create: async ({ tabId }: { tabId: number }) => {
        of(tabId).windowId = 3;
        return { id: 3 };
      },
    },
    tabs: {
      query: async ({ windowId }: { windowId?: number } = {}) =>
        structuredClone(tabs.filter((t) => windowId === undefined || t.windowId === windowId)),
      group: async (o: { tabIds: number[]; groupId?: number }) => {
        for (const id of o.tabIds) {
          // Real Firefox may destroy a tab that `group` has to pull out of another window.
          if (o.groupId === 10 && of(id).windowId !== 1) tabs.splice(tabs.indexOf(of(id)), 1);
          else of(id).groupId = o.groupId ?? 30;
        }
        return o.groupId ?? 30;
      },
      ungroup: async (ids: number[]) => {
        for (const id of ids) of(id).groupId = -1;
      },
      // The array order is the strip order of each window.
      move: async (ids: number | number[], to: { windowId?: number; index: number }) => {
        for (const id of [ids].flat()) {
          const moved = of(id);
          tabs.splice(tabs.indexOf(moved), 1);
          moved.windowId = to.windowId ?? moved.windowId;
          const same = tabs.filter((t) => t.windowId === moved.windowId);
          const before = to.index < 0 ? undefined : same[to.index];
          tabs.splice(before ? tabs.indexOf(before) : tabs.length, 0, moved);
        }
      },
    },
  });
});

const merge = (confirmed: boolean) =>
  tabGroupsMerge.messages?.["tab-groups-merge/merge"]?.({ targetId: 10, confirmed }, {});

test("merging across windows needs a confirmation", async () => {
  await expect(merge(false)).rejects.toThrow("Confirm");
  expect(of(2).windowId).toBe(2);
});

test("tabs of another window are moved over before they are grouped", async () => {
  await merge(true);
  expect(of(2)).toMatchObject({ windowId: 1, groupId: 10 });
});

test("a tab that did not move is not pulled over by grouping", async () => {
  browser.tabs.move = (async () => []) as unknown as typeof browser.tabs.move;
  await merge(true);
  expect(of(2)).toMatchObject({ windowId: 2, groupId: 20 });
});

test("undo restores the group, also when its window has closed", async () => {
  await merge(true);
  expect(of(2)).toMatchObject({ windowId: 1, groupId: 10 });
  await tabGroupsMerge.messages?.["tab-groups-merge/undo"]?.(null, {});
  expect(of(2)).toMatchObject({ windowId: 3, groupId: 30 });
  expect(of(1).groupId).toBe(10);
  expect(update).toHaveBeenCalledWith(30, { title: "Work", color: "red", collapsed: false });
});

test("undo puts tabs back in their old order within one window", async () => {
  tabs = [tab(1, 1, 0, 10), tab(2, 1, 1, -1), tab(3, 1, 2, 20), tab(4, 1, 3, 20), tab(5, 1, 4, -1)];
  groups = groups.map((g) => ({ ...g, windowId: 1 }));
  await merge(false);
  // Firefox pulls the merged tabs up to the target group.
  tabs = [1, 3, 4, 2, 5].map(of);
  await tabGroupsMerge.messages?.["tab-groups-merge/undo"]?.(null, {});
  expect(tabs.map((t) => t.id)).toEqual([1, 2, 3, 4, 5]);
});

test("private groups are not offered", async () => {
  for (const t of tabs) t.incognito = true;
  await expect(merge(true)).rejects.toThrow("changed");
});
