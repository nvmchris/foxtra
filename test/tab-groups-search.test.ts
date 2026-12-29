import { expect, test, vi } from "vitest";
import { searchGroups, tabGroupsSearch } from "../src/features/tab-groups-search";
import { stubBrowser } from "./fake-browser";

test("results carry the group name", () => {
  const groups = [{ id: 5, name: "Work", tabs: [{ id: 1, title: "Invoices", url: "" }] }];
  const found = searchGroups(groups as never, "invo");
  expect(found.map((f) => [f.tab.id, f.group])).toEqual([[1, "Work"]]);
});

test("showing a result opens its collapsed group, then activates the tab", async () => {
  const calls: unknown[] = [];
  const record = vi.fn(async (...args: unknown[]) => calls.push(args));
  stubBrowser({
    tabs: { get: async () => ({ id: 1, groupId: 5, windowId: 2 }), update: record },
    tabGroups: { update: record },
    windows: { update: record },
  });
  await tabGroupsSearch.messages?.["tab-groups-search/show"]?.({ tabId: 1 }, {} as never);
  expect(calls).toEqual([
    [5, { collapsed: false }],
    [1, { active: true }],
    [2, { focused: true }],
  ]);
});
