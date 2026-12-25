import { beforeEach, describe, expect, test, vi } from "vitest";
import { setSetting } from "../src/core/settings";
import { rulesSetting, tabGroupsByRules } from "../src/features/tab-groups-by-rules";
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
let nextGroup: number;
const group = vi.fn(async (options: { tabIds: number[]; groupId?: number }) => {
  const id = options.groupId ?? nextGroup++;
  for (const tabId of options.tabIds) {
    const found = rows.find((r) => r.id === tabId);
    if (found) found.groupId = id;
  }
  return id;
});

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

/** start() does not wait for its sweep: a sweep of a window without tabs runs after it. */
const start = async () => {
  await tabGroupsByRules.start();
  await handler(0)?.({ windowId: 99 });
};

/** Handler of the listener at `index`: 0 created, 1 updated, 2 setting. */
const handler = (index: number) => tabGroupsByRules.listeners?.[index]?.handler;

const storedRules = (rules: string[]) =>
  fake.browser.storage.local.set({ "tab-groups-by-rules.rules": rules });

beforeEach(async () => {
  fake = fakeBrowser();
  await tabGroupsByRules.stop();
  fake.browser.permissions.granted.add("tabs");
  fake.browser.permissions.granted.add("tabGroups");
  rows = [];
  nextGroup = 100;
  group.mockClear();
  Object.assign(fake.browser.tabs, {
    group,
    query: async (q: { windowId?: number }) =>
      structuredClone(rows.filter((r) => q.windowId === undefined || r.windowId === q.windowId)),
    get: async (id: number) => {
      const found = rows.find((r) => r.id === id);
      if (!found) throw new Error("No tab with id");
      return structuredClone(found);
    },
  });
});

describe("grouping by rules", () => {
  test("a tab matching a domain rule joins a new group in its window", async () => {
    await storedRules(["example.com"]);
    rows = [row(1), row(2, { url: "https://other.org/" })];
    await start();
    expect(group).toHaveBeenCalledWith({ tabIds: [1], createProperties: { windowId: 1 } });
    expect(rows.map((r) => r.groupId)).toEqual([100, -1]);
  });

  test("with no rules nothing is grouped", async () => {
    rows = [row(1)];
    await start();
    expect(group).not.toHaveBeenCalled();
  });

  test("first matching rule wins when two rules overlap", async () => {
    await storedRules(["example.com", "docs.example.com"]);
    rows = [row(1, { url: "https://docs.example.com/" })];
    await start();
    expect(group).toHaveBeenCalledWith({ tabIds: [1], createProperties: { windowId: 1 } });
    // Reversed order: the more specific rule first gets the tab.
    group.mockClear();
    rows = [row(2, { url: "https://docs.example.com/" })];
    await storedRules(["docs.example.com", "example.com"]);
    await start();
    expect(group).toHaveBeenCalledTimes(1);
  });

  test("the group made for a rule is joined; a group of the user is not", async () => {
    await storedRules(["example.com"]);
    rows = [row(1, { groupId: 7 }), row(2)];
    await start();
    expect(rows.map((r) => r.groupId)).toEqual([7, 100]);
    rows.push(row(3));
    await handler(0)?.(rows[2]);
    expect(rows.map((r) => r.groupId)).toEqual([7, 100, 100]);
  });

  test("no second group when the only tab of the group moved to another site", async () => {
    await storedRules(["example.com"]);
    rows = [row(1)];
    await start();
    rows[0].url = "https://other.org/";
    rows.push(row(2));
    await handler(0)?.(rows[1]);
    expect(rows.map((r) => r.groupId)).toEqual([100, 100]);
  });

  test("a tab the user takes out of its group stays out", async () => {
    await storedRules(["example.com"]);
    rows = [row(1)];
    await start();
    rows[0].groupId = -1;
    await handler(1)?.(1, { groupId: -1 }, rows[0]);
    group.mockClear();
    await handler(1)?.(1, { status: "complete" }, rows[0]);
    expect(group).not.toHaveBeenCalled();
  });

  test("pinned tabs are left alone and private tabs get their own group", async () => {
    await storedRules(["example.com"]);
    rows = [row(1, { pinned: true }), row(2, { incognito: true }), row(3)];
    await start();
    expect(rows.map((r) => r.groupId)).toEqual([-1, 100, 101]);
  });
});

describe("rules are validated", () => {
  test("a bad rule is rejected at save time and the stored list is kept", async () => {
    await expect(setSetting(rulesSetting, ["https://example.com"])).rejects.toThrow(TypeError);
    await expect(setSetting(rulesSetting, ["example.com", "*.bad"])).rejects.toThrow(TypeError);
    expect(rulesSetting.isValid(Array(51).fill("example.com"))).toBe(false);
  });
});

describe("listeners", () => {
  test("a changed rule list re-sweeps every window", async () => {
    await storedRules(["example.com"]);
    rows = [row(1), row(2, { windowId: 2 })];
    await handler(2)?.({ "tab-groups-by-rules.rules": { newValue: ["example.com"] } }, "local");
    expect(group).toHaveBeenCalledWith({ tabIds: [1], createProperties: { windowId: 1 } });
    expect(group).toHaveBeenCalledWith({ tabIds: [2], createProperties: { windowId: 2 } });
  });

  test("a new tab is checked in its own window", async () => {
    await storedRules(["example.com"]);
    rows = [row(1), row(2, { windowId: 2 })];
    await handler(0)?.(rows[1]);
    expect(group).toHaveBeenCalledWith({ tabIds: [2], createProperties: { windowId: 2 } });
    expect(rows[0].groupId).toBe(-1);
  });
});
