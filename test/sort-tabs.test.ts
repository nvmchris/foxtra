import { describe, expect, test } from "vitest";
import { restoreOrder, sortGroups, sortTabs } from "../src/shared/sort-tabs";

const tab = (id: number, fields: Partial<Parameters<typeof sortTabs>[0][number]> = {}) => ({
  id,
  title: undefined,
  url: undefined,
  pinned: false,
  groupId: -1,
  lastAccessed: undefined,
  ...fields,
});

describe("sortTabs", () => {
  test("sorts by title, case-insensitively and with numbers in natural order", () => {
    const tabs = [
      tab(1, { title: "tab 10" }),
      tab(2, { title: "Banana" }),
      tab(3, { title: "tab 2" }),
      tab(4, { title: "apple" }),
    ];
    expect(sortTabs(tabs, "title")).toEqual([4, 2, 3, 1]);
  });

  test("sorts by domain using the reversed host, so subdomains sit next to their parent", () => {
    const tabs = [
      tab(1, { url: "https://b.org/x" }),
      tab(2, { url: "https://a.example.com/" }),
      tab(3, { url: "https://example.com/" }),
    ];
    expect(sortTabs(tabs, "domain")).toEqual([3, 2, 1]);
  });

  test("sorts by last use, most recent first", () => {
    const tabs = [
      tab(1, { lastAccessed: 100 }),
      tab(2, { lastAccessed: 300 }),
      tab(3, { lastAccessed: 200 }),
    ];
    expect(sortTabs(tabs, "lastUse")).toEqual([2, 3, 1]);
  });

  test("missing or invalid title, URL and lastAccessed sort last", () => {
    const tabs = [
      tab(1, { title: undefined, url: undefined, lastAccessed: undefined }),
      tab(2, { title: "a", url: "https://a.test/", lastAccessed: 5 }),
      tab(3, { title: "", url: "not a url", lastAccessed: Number.NaN }),
    ];
    expect(sortTabs(tabs, "title")).toEqual([2, 1, 3]);
    expect(sortTabs(tabs, "domain")).toEqual([2, 1, 3]);
    expect(sortTabs(tabs, "lastUse")).toEqual([2, 1, 3]);
  });

  test("pinned tabs stay in front in their current order and are not sorted", () => {
    const tabs = [
      tab(1, { title: "z", pinned: true }),
      tab(2, { title: "b" }),
      tab(3, { title: "y", pinned: true }),
      tab(4, { title: "a" }),
    ];
    expect(sortTabs(tabs, "title")).toEqual([1, 3, 4, 2]);
  });

  test("tabs of one group stay together, placed where their first member sorts", () => {
    const tabs = [
      tab(1, { title: "b", groupId: 5 }),
      tab(2, { title: "z" }),
      tab(3, { title: "a", groupId: 5 }),
      tab(4, { title: "m" }),
    ];
    expect(sortTabs(tabs, "title")).toEqual([3, 1, 4, 2]);
  });

  test("equal keys keep their original order", () => {
    const tabs = [tab(1, { title: "same" }), tab(2, { title: "same" }), tab(3, { title: "same" })];
    expect(sortTabs(tabs, "title")).toEqual([1, 2, 3]);
  });

  test("empty input returns an empty order and does not mutate the input", () => {
    expect(sortTabs([], "title")).toEqual([]);
    const tabs = [tab(1, { title: "b" }), tab(2, { title: "a" })];
    const copy = structuredClone(tabs);
    sortTabs(tabs, "title");
    expect(tabs).toEqual(copy);
  });
});

describe("sortGroups", () => {
  const group = (
    id: number,
    fields: { title?: string; size?: number; lastUsed?: number } = {},
  ) => ({
    id,
    size: 1,
    ...fields,
  });

  test("sorts by name, case-insensitively, with empty names last", () => {
    const groups = [
      group(1, { title: "" }),
      group(2, { title: "beta" }),
      group(3, { title: "Alpha" }),
    ];
    expect(sortGroups(groups, "name")).toEqual([3, 2, 1]);
  });

  test("sorts by size, largest first, and keeps the original order for ties", () => {
    const groups = [group(1, { size: 2 }), group(2, { size: 5 }), group(3, { size: 2 })];
    expect(sortGroups(groups, "size")).toEqual([2, 1, 3]);
  });

  test("sorts by last use, most recent first, with a missing timestamp treated as oldest", () => {
    const groups = [group(1, { lastUsed: 10 }), group(2), group(3, { lastUsed: 30 })];
    expect(sortGroups(groups, "lastUse")).toEqual([3, 1, 2]);
  });

  test("empty input returns an empty order", () => {
    expect(sortGroups([], "name")).toEqual([]);
  });
});

describe("restoreOrder", () => {
  test("returns the saved order without the tabs that were closed", () => {
    expect(restoreOrder([4, 1, 3, 2], new Set([1, 2, 4]))).toEqual([4, 1, 2]);
  });

  test("returns an empty order when nothing is open", () => {
    expect(restoreOrder([1, 2], new Set())).toEqual([]);
  });
});
