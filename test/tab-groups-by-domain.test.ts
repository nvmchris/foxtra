import { beforeEach, describe, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { readErrors } from "../src/core/errors";
import { setEnabled } from "../src/core/state";
import { tabGroupsByDomain } from "../src/features/tab-groups-by-domain";
import { fakeBrowser } from "./fake-browser";

type Row = {
  id: number;
  windowId: number;
  index: number;
  url: string;
  pinned: boolean;
  groupId: number;
  incognito: boolean;
};

let fake: ReturnType<typeof fakeBrowser>;
let rows: Row[];
let group: ReturnType<typeof vi.fn>;
let query: ReturnType<typeof vi.fn>;
/** Runs after each tabs.query answered, to let a test close a tab mid-sweep. */
let afterQuery: () => void;

const row = (id: number, over: Partial<Row> = {}): Row => ({
  id,
  windowId: 1,
  index: id,
  url: "https://example.com/",
  pinned: false,
  groupId: -1,
  incognito: false,
  ...over,
});

/** Replaces the open tabs, keeping the array the fake reads from. */
const open = (...tabs: Row[]) => {
  rows.splice(0, rows.length, ...tabs);
};

/** Resolves when the sweeps asked for so far are done: a sweep of a window with no tabs. */
const idle = async () => {
  await tabGroupsByDomain.listeners?.[0]?.handler({ windowId: 99 });
};

const start = async () => {
  await tabGroupsByDomain.start();
  await idle();
};

/** The handler of the listener at `index` in the feature: 0 created, 1 updated, 2 setting. */
const handler = (index: number) => tabGroupsByDomain.listeners?.[index]?.handler;

const update = (id: number, change: object) =>
  handler(1)?.(id, change, structuredClone(rows.find((r) => r.id === id)));

/** As if the user took the tab out of its group. */
const takeOut = async (id: number) => {
  const tab = rows.find((r) => r.id === id) as Row;
  tab.groupId = -1;
  await update(id, { groupId: -1 });
};

const navigate = async (id: number, url: string) => {
  (rows.find((r) => r.id === id) as Row).url = url;
  await update(id, { url });
};

beforeEach(async () => {
  // Waits for work left over from the test before, and forgets it.
  if (fake) await tabGroupsByDomain.stop();
  fake = fakeBrowser();
  fake.browser.permissions.granted.add("tabs");
  rows = fake.browser.tabs.rows as Row[];
  open();
  afterQuery = () => {};
  const answer = fake.browser.tabs.query;
  query = vi.fn(async (filter: { windowId?: number }) => {
    // A real answer takes a round trip to the parent process.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const tabs = await answer(filter);
    afterQuery();
    return tabs;
  });
  group = vi.fn(fake.browser.tabs.group);
  Object.assign(fake.browser.tabs, { query, group });
});

describe("grouping on start and on events", () => {
  test("two tabs of one domain get a new group in their window; other domains stay", async () => {
    open(row(1), row(2), row(3, { url: "https://other.org/" }));
    await start();
    expect(group).toHaveBeenCalledOnce();
    expect(group).toHaveBeenCalledWith({ tabIds: [1, 2], createProperties: { windowId: 1 } });
    expect(rows.map((r) => r.groupId)).toEqual([100, 100, -1]);
  });

  test("a single tab is not grouped with the default minimum of two", async () => {
    open(row(1));
    await start();
    expect(group).not.toHaveBeenCalled();
  });

  test("the minimum tab count is read from storage", async () => {
    await fake.browser.storage.local.set({ "tab-groups-by-domain.minTabs": 3 });
    open(row(1), row(2));
    await start();
    expect(group).not.toHaveBeenCalled();
    rows.push(row(3));
    await handler(0)?.({ windowId: 1 });
    expect(group).toHaveBeenCalledWith({ tabIds: [1, 2, 3], createProperties: { windowId: 1 } });
  });

  test("a tab event sweeps only its own window", async () => {
    open(row(1, { windowId: 1 }), row(2, { windowId: 1 }), row(3, { windowId: 2 }));
    await handler(0)?.({ windowId: 2 });
    expect(group).not.toHaveBeenCalled();
  });

  test("an update without a new URL or a finished load does nothing", async () => {
    open(row(1), row(2));
    await handler(1)?.(1, { status: "loading" }, row(1));
    expect(group).not.toHaveBeenCalled();
    await handler(1)?.(1, { status: "complete" }, row(1));
    expect(group).toHaveBeenCalledOnce();
  });
});

describe("existing groups", () => {
  test("a new tab joins the group the feature made for its domain", async () => {
    open(row(1), row(2));
    await start();
    rows.push(row(3));
    await handler(0)?.({ windowId: 1 });
    expect(rows.map((r) => r.groupId)).toEqual([100, 100, 100]);
  });

  test("it still joins when a tab of that group has moved to another domain", async () => {
    open(row(1), row(2), row(3));
    await start();
    await navigate(1, "https://other.org/");
    rows.push(row(4), row(5));
    await handler(0)?.({ windowId: 1 });
    expect(rows.map((r) => r.groupId)).toEqual([100, 100, 100, 100, 100]);
  });

  test("tabs are never added to a group the user made", async () => {
    open(row(1, { groupId: 7 }), row(2), row(3));
    await start();
    expect(rows.map((r) => r.groupId)).toEqual([7, 100, 100]);
  });

  test("a group with mixed domains is not joined and no tab is taken out of it", async () => {
    open(row(1, { groupId: 8, url: "https://other.org/" }), row(2, { groupId: 8 }), row(3));
    await start();
    expect(group).not.toHaveBeenCalled();
    expect(rows.map((r) => r.groupId)).toEqual([8, 8, -1]);
  });

  test("tabs the user grouped or pinned are never moved", async () => {
    open(
      row(1, { groupId: 5 }),
      row(2, { groupId: 5 }),
      row(3, { pinned: true }),
      row(4, { pinned: true }),
    );
    await start();
    expect(group).not.toHaveBeenCalled();
  });
});

describe("tabs that change while grouping runs", () => {
  const other = { url: "https://other.org/" };

  test("a tab that closes before the group call does not stop the other groups", async () => {
    open(row(1), row(2), row(3, other), row(4, other));
    afterQuery = () => {
      if (rows[0].id === 1) rows.shift();
    };
    await start();
    expect(rows.map((r) => r.groupId)).toEqual([-1, 100, 100]);
    expect((await readErrors()).length).toBe(1);
  });

  test("a group that disappears does not stop the other groups", async () => {
    open(row(1), row(2), row(3, other), row(4, other));
    await start();
    rows.push(row(5), row(6, other));
    afterQuery = () => {
      for (const tab of rows) if (tab.groupId === 100) tab.groupId = -1;
    };
    await handler(0)?.({ windowId: 1 });
    expect(rows[5].groupId).toBe(101);
  });

  test("events that wait for a sweep share one query and no tab is read on its own", async () => {
    open(row(1), row(2), row(3, { windowId: 2 }), row(4, { windowId: 2 }));
    const created = handler(0);
    await Promise.all([1, 2, 1, 2, 1, 2].map((windowId) => created?.({ windowId })));
    expect(query).toHaveBeenCalledTimes(2);
    expect(group).toHaveBeenCalledTimes(2);
  });

  test("a tab that navigated before the event is not counted", async () => {
    open(row(1), row(2, { url: "about:blank" }), row(3, { url: "https://other.org/" }));
    await handler(0)?.({ windowId: 1 });
    expect(group).not.toHaveBeenCalled();
  });

  test("overlapping events create one group, not two", async () => {
    open(row(1), row(2));
    const created = handler(0);
    await Promise.all([created?.({ windowId: 1 }), created?.({ windowId: 1 })]);
    expect(group).toHaveBeenCalledOnce();
    expect(rows.map((r) => r.groupId)).toEqual([100, 100]);
  });
});

describe("private windows and restricted pages", () => {
  test("normal and private tabs of one domain are grouped separately", async () => {
    open(row(1), row(2, { incognito: true }), row(3, { incognito: true }));
    await start();
    expect(group).toHaveBeenCalledOnce();
    expect(group).toHaveBeenCalledWith({ tabIds: [2, 3], createProperties: { windowId: 1 } });
  });

  test("about: and extension pages are never grouped", async () => {
    open(row(1, { url: "about:addons" }), row(2, { url: "moz-extension://abc/x.html" }));
    await start();
    expect(group).not.toHaveBeenCalled();
  });
});

describe("a tab the user takes out of a group", () => {
  test("is left alone until its domain changes", async () => {
    open(row(1), row(2), row(3));
    await start();
    await takeOut(3);
    await start();
    await navigate(3, "https://example.com/next");
    await start();
    expect(rows[2].groupId).toBe(-1);

    await navigate(3, "https://other.org/");
    await navigate(3, "https://example.com/");
    await start();
    expect(rows[2].groupId).toBe(100);
  });

  test("is left alone when that event also woke the background page", async () => {
    const running = () => boot([tabGroupsByDomain]);
    await setEnabled("tab-groups-by-domain", true);
    open(row(1), row(2), row(3));
    await running().settled();
    await idle();
    fake.restart();
    rows[2].groupId = -1;
    const woken = running();
    fake.browser.tabs.onUpdated.emit(3, { groupId: -1 }, structuredClone(rows[2]));
    await woken.settled();
    await idle();
    expect(rows.map((r) => r.groupId)).toEqual([100, 100, -1]);
  });
});

describe("switching off", () => {
  test("keeps the groups and drops listeners and stored bookkeeping", async () => {
    const runtime = boot([tabGroupsByDomain]);
    await setEnabled("tab-groups-by-domain", true);
    open(row(1), row(2), row(3));
    await runtime.settled();
    await idle();
    await takeOut(3);
    await setEnabled("tab-groups-by-domain", false);
    await runtime.settled();
    expect(rows.map((r) => r.groupId)).toEqual([100, 100, -1]);
    expect(fake.browser.tabs.onCreated.listeners.size).toBe(0);
    expect(fake.browser.tabs.onUpdated.listeners.size).toBe(0);
    const keys = Object.keys(fake.browser.storage.session.data);
    expect(keys.filter((key) => key.startsWith("tab-groups-by-domain"))).toEqual([]);
  });

  test("a sweep that was still waiting groups nothing", async () => {
    open(row(1), row(2));
    const pending = handler(0)?.({ windowId: 1 });
    await tabGroupsByDomain.stop();
    await pending;
    expect(group).not.toHaveBeenCalled();
  });
});
