import { beforeEach, describe, expect, test, vi } from "vitest";
import { arrangeTabs, sortWindow, tabSort, tabsToMove, undoSort } from "../src/features/tab-sort";
import { fakeBrowser } from "./fake-browser";

type FakeTab = {
  id: number;
  windowId: number;
  title: string;
  url: string;
  pinned: boolean;
  lastAccessed: number;
  groupId: number;
};

let window: FakeTab[];
let move: ReturnType<typeof vi.fn>;

const tab = (id: number, fields: Partial<FakeTab> = {}): FakeTab => ({
  id,
  windowId: 1,
  title: `tab ${id}`,
  url: `https://site${id}.test/`,
  pinned: false,
  lastAccessed: id,
  groupId: -1,
  ...fields,
});

const ids = () => window.map((t) => t.id);

/** Moves a tab inside its own window, as Firefox does. */
function place(id: number, info: { windowId: number; index: number }) {
  const mine = window.filter((t) => t.windowId === info.windowId);
  const at = mine.findIndex((t) => t.id === id);
  if (at < 0) throw new Error(`No tab with id: ${id}`);
  // Like Firefox: the moved tab joins the group of the tab that was at the target index.
  const group = mine[info.index]?.groupId ?? -1;
  const [moved] = mine.splice(at, 1);
  if (info.index !== at) moved.groupId = group;
  mine.splice(info.index, 0, moved);
  window = [...window.filter((t) => t.windowId !== info.windowId), ...mine];
}

beforeEach(() => {
  const { browser } = fakeBrowser();
  window = [];
  move = vi.fn(async (id: number, info: { windowId: number; index: number }) => place(id, info));
  Object.assign(browser, { windows: { getCurrent: async () => ({ id: 1 }) } });
  Object.assign(browser.runtime, {
    // Routes popup messages straight to the feature's handlers, in the envelope `send` expects.
    sendMessage: async ({ type, data }: { type: string; data: unknown }) => ({
      ok: true,
      value: await (tabSort.messages as Record<string, (d: unknown, s: object) => unknown>)[type]?.(
        data,
        {},
      ),
    }),
  });
  Object.assign(browser.tabs, {
    query: async ({ windowId }: { windowId: number }) =>
      window.filter((t) => t.windowId === windowId).map((t, index) => ({ ...t, index })),
    move,
    // Before the group if the tab leads it, after it otherwise.
    ungroup: async (id: number) => {
      const members = window.filter((t) => t.groupId === window.find((o) => o.id === id)?.groupId);
      const moved = members.find((t) => t.id === id) as FakeTab;
      const first = window.indexOf(members[0]);
      const to = members[0] === moved ? first : first + members.length - 1;
      window.splice(window.indexOf(moved), 1);
      window.splice(to, 0, moved);
      moved.groupId = -1;
    },
  });
});

describe("tabsToMove", () => {
  test("moves only the tab that is out of place", () => {
    const current = [tab(1), tab(2), tab(3), tab(4)];
    expect(tabsToMove(current, [2, 3, 4, 1])).toEqual([1]);
  });

  test("never moves pinned tabs", () => {
    const current = [tab(1, { pinned: true }), tab(2), tab(3)];
    expect(tabsToMove(current, [1, 3, 2])).toEqual([2]);
  });
});

describe("sortWindow", () => {
  test("sorts by title and keeps pinned tabs in front", () => {
    window = [
      tab(1, { title: "pin z", pinned: true }),
      tab(2, { title: "c" }),
      tab(3, { title: "a" }),
      tab(4, { title: "b" }),
    ];
    return sortWindow(1, "title").then(() => {
      expect(ids()).toEqual([1, 3, 4, 2]);
    });
  });

  test("sorts by domain and by last use", async () => {
    window = [tab(1, { url: "https://b.test/" }), tab(2, { url: "https://a.test/" })];
    await sortWindow(1, "domain");
    expect(ids()).toEqual([2, 1]);
    window = [tab(1, { lastAccessed: 1 }), tab(2, { lastAccessed: 9 })];
    await sortWindow(1, "lastUse");
    expect(ids()).toEqual([2, 1]);
  });

  test("moves as few tabs as possible", async () => {
    window = [
      tab(1, { lastAccessed: 1 }),
      tab(2, { lastAccessed: 4 }),
      tab(3, { lastAccessed: 3 }),
      tab(4, { lastAccessed: 2 }),
    ];
    const report = await sortWindow(1, "lastUse");
    expect(ids()).toEqual([2, 3, 4, 1]);
    expect(move).toHaveBeenCalledTimes(1);
    expect(report).toEqual({ moved: 1, skipped: 0 });
  });

  test("the previous order can be restored", async () => {
    window = [tab(1, { title: "c" }), tab(2, { title: "a" }), tab(3, { title: "b" })];
    await sortWindow(1, "title");
    expect(ids()).toEqual([2, 3, 1]);
    await undoSort(1);
    expect(ids()).toEqual([1, 2, 3]);
  });

  test("undo skips tabs that were closed and places tabs opened since last", async () => {
    window = [tab(1, { title: "c" }), tab(2, { title: "a" }), tab(3, { title: "b" })];
    await sortWindow(1, "title");
    window = window.filter((t) => t.id !== 3).concat(tab(9));
    await undoSort(1);
    expect(ids()).toEqual([1, 2, 9]);
  });

  test("a tab that closes during the sort is skipped without an error", async () => {
    window = [tab(1, { title: "c" }), tab(2, { title: "b" }), tab(3, { title: "a" })];
    let first = true;
    move.mockImplementationOnce(async (id: number, info: { windowId: number; index: number }) => {
      if (first) window = window.filter((t) => t.id !== 2); // Closed right before the move.
      first = false;
      place(id, info);
    });
    const report = await sortWindow(1, "title");
    expect(ids()).toEqual([3, 1]);
    expect(report.skipped).toBe(1);
  });

  test("a tab that opens during the sort keeps the sorted order of the others", async () => {
    window = [tab(1, { title: "c" }), tab(2, { title: "b" }), tab(3, { title: "a" })];
    let first = true;
    move.mockImplementationOnce(async (id: number, info: { windowId: number; index: number }) => {
      if (first) window.unshift(tab(9, { title: "new" }));
      first = false;
      place(id, info);
    });
    await sortWindow(1, "title");
    expect(ids().filter((id) => id !== 9)).toEqual([3, 2, 1]);
  });

  test("tab groups stay where they are, and undo restores the order around them", async () => {
    const group = { groupId: 5 };
    window = [tab(1, { title: "c" }), tab(2, group), tab(3, group), tab(4, { title: "a" })];
    await sortWindow(1, "title");
    expect(ids()).toEqual([4, 1, 2, 3]);
    expect(move.mock.calls.map(([id]) => id)).toEqual([4]);
    await undoSort(1);
    expect(ids()).toEqual([1, 2, 3, 4]);
  });

  test("undo does not pull several tabs into a group they are placed behind", async () => {
    const group = { groupId: 5 };
    window = [tab(1, { title: "c" }), tab(2, group), tab(3, group), tab(4, { title: "a" })];
    window.push(tab(5, { title: "b" }));
    await sortWindow(1, "title");
    await undoSort(1);
    expect(ids()).toEqual([1, 2, 3, 4, 5]);
    expect(window.map((t) => t.groupId)).toEqual([-1, 5, 5, -1, -1]);
  });

  test("only the given window is touched", async () => {
    window = [tab(1, { title: "b" }), tab(2, { title: "a", windowId: 2 }), tab(3, { title: "a" })];
    await sortWindow(1, "title");
    expect(window.filter((t) => t.windowId === 1).map((t) => t.id)).toEqual([3, 1]);
    expect(window.find((t) => t.id === 2)?.windowId).toBe(2);
  });
});

describe("arrangeTabs", () => {
  test("reaches every order of five tabs", async () => {
    const perms: number[][] = [];
    const permute = (rest: number[], done: number[]) => {
      if (!rest.length) perms.push(done);
      for (const x of rest)
        permute(
          rest.filter((y) => y !== x),
          [...done, x],
        );
    };
    permute([1, 2, 3, 4, 5], []);
    for (const target of perms) {
      window = [1, 2, 3, 4, 5].map((id) => tab(id));
      await arrangeTabs(1, target);
      expect(ids()).toEqual(target);
    }
  });
});

describe("undo and stop", () => {
  test("undo without a saved sort throws", async () => {
    window = [tab(1)];
    await expect(undoSort(1)).rejects.toThrow("Nothing to undo");
  });

  test("stop leaves no saved order behind", async () => {
    window = [tab(1, { title: "b" }), tab(2, { title: "a" })];
    await sortWindow(1, "title");
    await tabSort.stop();
    await expect(undoSort(1)).rejects.toThrow("Nothing to undo");
  });

  test("the messages sort and undo the window they are given", async () => {
    window = [tab(1, { title: "b" }), tab(2, { title: "a" })];
    const sort = tabSort.messages?.["tab-sort/sort"];
    const undo = tabSort.messages?.["tab-sort/undo"];
    await sort?.({ windowId: 1, by: "title" }, {} as browser.runtime.MessageSender);
    expect(ids()).toEqual([2, 1]);
    await undo?.({ windowId: 1 }, {} as browser.runtime.MessageSender);
    expect(ids()).toEqual([1, 2]);
  });
});

describe("popup actions", () => {
  const action = (id: string) => {
    const found = tabSort.popup?.actions?.find((a) => a.id === id);
    if (!found) throw new Error(`no action ${id}`);
    return found;
  };

  test("offers three sorts and a restore that is unavailable until a sort", async () => {
    expect(tabSort.popup?.actions?.map((a) => a.label)).toEqual([
      "Sort by title",
      "Sort by domain",
      "Sort by last use",
      "Restore previous order",
    ]);
    window = [tab(1, { title: "b" }), tab(2, { title: "a" })];
    const undo = action("tab-sort-undo");
    expect(await undo.available?.()).toEqual({
      ok: false,
      reason: "Nothing to restore yet: sort this window first.",
    });
    await action("tab-sort-title").run();
    expect(ids()).toEqual([2, 1]);
    expect(await undo.available?.()).toEqual({ ok: true });
    await undo.run();
    expect(ids()).toEqual([1, 2]);
  });
});
