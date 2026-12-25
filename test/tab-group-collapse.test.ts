import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { tabGroupCollapse } from "../src/features/tab-group-collapse";
import { FakeEvent, fakeBrowser } from "./fake-browser";

const NOW = Date.UTC(2026, 0, 1, 12, 0, 0);
const MIN = 60_000;

type Row = {
  id: number;
  windowId: number;
  groupId: number;
  active: boolean;
  lastAccessed: number;
};

let fake: ReturnType<typeof fakeBrowser>;
let rows: Row[];
const update = vi.fn(async (_groupId: number, _info: { collapsed: boolean }) => {});
const onUpdated = new FakeEvent<[{ id: number; collapsed: boolean }]>();

const row = (id: number, over: Partial<Row> = {}): Row => ({
  id,
  windowId: 1,
  groupId: 100,
  active: false,
  lastAccessed: NOW,
  ...over,
});

/** The listener at `index` in the feature: 0 group updated, 1 alarm. */
const listener = (index: number) => tabGroupCollapse.listeners?.[index]?.handler;
const check = () => listener(1)?.({ name: "tab-group-collapse:check", scheduledTime: NOW });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  fake = fakeBrowser();
  fake.browser.permissions.granted.add("tabGroups");
  rows = [];
  update.mockClear();
  Object.assign(fake.browser, { tabGroups: { update, onUpdated } });
  Object.assign(fake.browser.tabs, {
    query: async () => structuredClone(rows),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("collapsing idle groups", () => {
  test("a group idle past the limit collapses", async () => {
    rows = [row(1, { lastAccessed: NOW - 31 * MIN }), row(2, { lastAccessed: NOW - 31 * MIN })];
    await check();
    expect(update).toHaveBeenCalledOnce();
    expect(update).toHaveBeenCalledWith(100, { collapsed: true });
  });

  test("a group with the active tab never collapses, however idle", async () => {
    rows = [row(1, { lastAccessed: NOW - 90 * MIN, active: true })];
    await check();
    expect(update).not.toHaveBeenCalled();
  });

  test("a group used recently stays open", async () => {
    rows = [row(1, { lastAccessed: NOW - 5 * MIN })];
    await check();
    expect(update).not.toHaveBeenCalled();
  });

  test("the group is idle only when its most recently used tab is idle", async () => {
    rows = [row(1, { lastAccessed: NOW - 90 * MIN }), row(2, { lastAccessed: NOW - 1 * MIN })];
    await check();
    expect(update).not.toHaveBeenCalled();
  });

  test("a group that is gone does not stop the others", async () => {
    rows = [row(1, { lastAccessed: 0 }), row(2, { groupId: 101, lastAccessed: 0 })];
    update.mockRejectedValueOnce(new Error("No group"));
    await check();
    expect(update).toHaveBeenCalledWith(101, { collapsed: true });
  });

  test("ungrouped tabs are never collapsed", async () => {
    rows = [row(1, { groupId: -1, lastAccessed: NOW - 90 * MIN })];
    await check();
    expect(update).not.toHaveBeenCalled();
  });

  test("the idle time is read from storage, and an invalid value falls back to the default", async () => {
    rows = [row(1, { lastAccessed: NOW - 5 * MIN })];
    await fake.browser.storage.local.set({ "tab-group-collapse.idleMinutes": 3 });
    await check();
    expect(update).toHaveBeenCalledWith(100, { collapsed: true });

    update.mockClear();
    await fake.browser.storage.local.set({ "tab-group-collapse.idleMinutes": 0 });
    await check();
    expect(update).not.toHaveBeenCalled();
  });
});

describe("groups the user opens by hand", () => {
  test("an opened group is not collapsed again at once, but after the idle time", async () => {
    rows = [row(1, { lastAccessed: NOW - 90 * MIN })];
    await listener(0)?.({ id: 100, collapsed: false });
    await check();
    expect(update).not.toHaveBeenCalled();

    vi.setSystemTime(NOW + 31 * MIN);
    await check();
    expect(update).toHaveBeenCalledWith(100, { collapsed: true });
  });

  test("a group that the feature collapsed itself does not count as opened", async () => {
    rows = [row(1, { lastAccessed: NOW - 90 * MIN })];
    await listener(0)?.({ id: 100, collapsed: true });
    await check();
    expect(update).toHaveBeenCalledWith(100, { collapsed: true });
  });

  test("stop removes the stored open times", async () => {
    await listener(0)?.({ id: 100, collapsed: false });
    await tabGroupCollapse.stop();
    expect(await fake.browser.storage.session.get("tab-group-collapse.opened")).toEqual({});
  });
});
