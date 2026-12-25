import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { readErrors } from "../src/core/errors";
import { setSetting } from "../src/core/settings";
import { setEnabled } from "../src/core/state";
import { newTabIndex, tabsNewPosition, where } from "../src/features/tabs-new-position";
import { FakeEvent, fakeBrowser, fakeTabStrip, type StripTab } from "./fake-browser";

type Tab = {
  id: number;
  index: number;
  windowId: number;
  active: boolean;
  pinned: boolean;
  groupId: number;
  lastAccessed?: number;
};

let fake: ReturnType<typeof fakeBrowser>;
let tabs: Tab[];
let moves: [number, { index: number }][];
let onCreated: FakeEvent<[Tab]>;

beforeEach(() => {
  fake = fakeBrowser();
  tabs = [];
  moves = [];
  onCreated = new FakeEvent<[Tab]>();
  Object.assign(fake.browser.tabs, {
    onCreated,
    query: async ({ windowId }: { windowId: number }) =>
      structuredClone(tabs.filter((tab) => tab.windowId === windowId)),
    get: async (id: number) => {
      const tab = tabs.find((t) => t.id === id);
      if (!tab) throw new Error("No tab");
      return tab;
    },
    move: vi.fn(async (id: number, props: { index: number }) => {
      moves.push([id, props]);
    }),
  });
});

/** Window 1: `before` tabs, the previous active one is index 1 with the latest access. */
function window(extra: Partial<Tab> = {}, pinned = 0) {
  const base = (id: number, index: number, over: Partial<Tab> = {}): Tab => ({
    id,
    index,
    windowId: 1,
    active: false,
    pinned: index < pinned,
    groupId: -1,
    lastAccessed: id,
    ...over,
  });
  tabs = [
    base(10, 0),
    base(11, 1, { lastAccessed: 50 }),
    base(12, 2),
    base(13, 3, { active: true, lastAccessed: 99, ...extra }),
  ];
  return tabs[3];
}

async function open(tab: Tab) {
  await Promise.all(onCreated.emit(tab));
}

async function running(mode: "next" | "end" | "start") {
  await setSetting(where, mode);
  const runtime = boot([tabsNewPosition]);
  await runtime.settled();
  await setEnabled("tabs-new-position", true);
  await vi.waitFor(() => expect(runtime.isRunning("tabs-new-position")).toBe(true));
}

test("computes the index for each position, keeping pinned tabs first", () => {
  expect(newTabIndex("end", 2, 5)).toBe(-1);
  expect(newTabIndex("start", 2, 5)).toBe(2);
  expect(newTabIndex("next", 0, 1)).toBe(2);
  expect(newTabIndex("next", 3, 0)).toBe(3);
});

test("next: moves the new tab right after the previously active tab", async () => {
  const fresh = window();
  await running("next");
  await open(fresh);
  expect(moves).toEqual([[13, { index: 2 }]]);
});

test("start: moves the new tab to the first place after the pinned tabs", async () => {
  const fresh = window({}, 1);
  tabs[0].pinned = true;
  await running("start");
  await open(fresh);
  expect(moves).toEqual([[13, { index: 1 }]]);
});

test("end: moves to the end, and does nothing when already last", async () => {
  const fresh = window();
  // The new tab sits between two others, so it has to move.
  tabs = [tabs[0], fresh, tabs[1], tabs[2]].map((tab, index) => ({ ...tab, index }));
  await running("end");
  await open(tabs[1]);
  expect(moves).toEqual([[13, { index: -1 }]]);
  moves.length = 0;
  window(); // The new tab is the last one now.
  await open(tabs[3]);
  expect(moves).toEqual([]);
});

test("leaves alone background, pinned and grouped tabs", async () => {
  const fresh = window();
  await running("start");
  for (const change of [{ active: false }, { pinned: true }, { groupId: 7 }]) {
    await open({ ...fresh, ...change });
  }
  expect(moves).toEqual([]);
});

test("next does nothing when the previous tab is unknown", async () => {
  const fresh = window();
  tabs[1].lastAccessed = undefined;
  tabs[0].lastAccessed = undefined;
  tabs[2].lastAccessed = undefined;
  await running("next");
  await open(fresh);
  expect(moves).toEqual([]);
});

test("a tab closed before the move is not an error, other errors are reported", async () => {
  const fresh = window();
  await running("start");
  Object.assign(fake.browser.tabs, {
    move: async () => {
      throw new Error("No tab with id: 13");
    },
    get: async () => {
      throw new Error("No tab with id: 13");
    },
  });
  await open(fresh);
  expect(await readErrors()).toEqual([]);

  Object.assign(fake.browser.tabs, {
    get: async () => fresh,
    move: async () => {
      throw new TypeError("boom");
    },
  });
  await open(fresh);
  await vi.waitFor(async () =>
    expect(await readErrors()).toEqual([
      expect.objectContaining({ feature: "tabs-new-position", name: "TypeError" }),
    ]),
  );
});

test("stopping removes the listener", async () => {
  const fresh = window();
  await running("end");
  await setEnabled("tabs-new-position", false);
  await vi.waitFor(() => expect(onCreated.listeners.size).toBe(0));
  await open(fresh);
  expect(moves).toEqual([]);
});

/** Tabs written as "A B:1 R*": `:n` is a group, `*` the active new tab. Earlier letters in
 * `accessed` were left longer ago. */
function strip(layout: string, accessed: string) {
  const tabs: StripTab[] = layout.split(" ").map((spec) => {
    const [name, group] = spec.replace("*", "").split(":");
    const active = spec.endsWith("*");
    const rank = accessed.indexOf(name);
    return {
      id: name.charCodeAt(0),
      windowId: 1,
      active,
      pinned: false,
      groupId: group ? Number(group) : -1,
      lastAccessed: active ? 100 : rank + 1,
    };
  });
  const api = fakeTabStrip(tabs);
  Object.assign(fake.browser.tabs, api);
  return api;
}

const layout = (tabs: StripTab[]) =>
  tabs.map((t) => String.fromCharCode(t.id) + (t.groupId === -1 ? "" : `:${t.groupId}`)).join(" ");

test.each([
  ["next", "moving right", "A R* B C", "ACB", "A B R C"],
  ["next", "previous inside a group", "A B:1 C:1 D R*", "ACDB", "A B:1 C:1 R D"],
  ["next", "previous last in a group", "R* A B:1 C:1 D", "ADBC", "A B:1 C:1 R D"],
  ["next", "group right after previous", "A B:1 C:1 R*", "BCA", "A R B:1 C:1"],
  ["start", "first tab grouped", "A:1 B:1 R*", "AB", "R A:1 B:1"],
  ["end", "last tab grouped", "A R* B:1 C:1", "ABC", "A B:1 C:1 R"],
] as const)("%s, %s: final order and groups", async (mode, _name, before, accessed, after) => {
  const tabs = strip(before, accessed);
  await running(mode);
  const fresh = tabs.strip.find((t) => t.active) as StripTab;
  await Promise.all(tabs.onCreated.emit(tabs.convert(fresh)));
  expect(layout(tabs.strip)).toBe(after);
});

test("tabs opened quickly one after another stay in the order they were opened", async () => {
  const tabs = strip("A B M N*", "BA");
  const [, , first, second] = tabs.strip;
  first.lastAccessed = 90;
  await running("next");
  // Each event shows its tab as it was when it opened.
  const events = [{ ...tabs.convert(first), active: true, lastAccessed: 80 }, tabs.convert(second)];
  await Promise.all(events.flatMap((tab) => tabs.onCreated.emit(tab)));
  expect(layout(tabs.strip)).toBe("A M N B");
});
