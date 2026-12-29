import { expect, test, vi } from "vitest";
import { tabGroupsSort } from "../src/features/tab-groups-sort";
import { stubBrowser } from "./fake-browser";

test("moves the groups of one window to the end in sorted order", async () => {
  const move = vi.fn(async () => {});
  const tab = (groupId: number, index: number) => ({ groupId, index, lastAccessed: index });
  stubBrowser({
    tabGroups: {
      query: async () => [
        { id: 1, windowId: 1, title: "b" },
        { id: 2, windowId: 1, title: "a" },
        { id: 3, windowId: 2, title: "c" },
      ],
      move,
    },
    tabs: { query: async () => [tab(1, 0), tab(1, 1), tab(2, 2), tab(3, 0)] },
  });
  const sort = tabGroupsSort.messages?.["tab-groups-sort/sort"];
  await sort?.({ windowId: 1, by: "size" }, {});
  expect(move.mock.calls).toEqual([
    [1, { index: -1 }],
    [2, { index: -1 }],
  ]);
  move.mockClear();
  await sort?.({ windowId: 1, by: "name" }, {});
  expect(move.mock.calls).toEqual([
    [2, { index: -1 }],
    [1, { index: -1 }],
  ]);
});
