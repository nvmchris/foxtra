import { expect, test } from "vitest";
import { handle, type TabInfo, TabListModel } from "../src/sidebar/model";

const tab = (id: number, index: number, extra: Partial<TabInfo> = {}): TabInfo => ({
  id,
  index,
  pinned: false,
  active: false,
  audible: false,
  title: `Tab ${id}`,
  url: `https://example.com/${id}`,
  ...extra,
});

const loaded = () => {
  const model = new TabListModel();
  model.load([tab(3, 2), tab(1, 0, { pinned: true }), tab(2, 1, { pinned: true, active: true })]);
  return model;
};

test("load orders pinned tabs before the rest, by tab strip index", () => {
  expect(loaded().ids()).toEqual([1, 2, 3]);
});

test("add inserts at the tab's index and replaces a row that is already known", () => {
  const model = loaded();
  expect([...model.add(tab(9, 1))]).toEqual([9]);
  expect(model.ids()).toEqual([1, 9, 2, 3]);
  model.add(tab(9, 1, { title: "New" }));
  expect(model.ids()).toEqual([1, 9, 2, 3]);
  expect(model.get(9)?.title).toBe("New");
});

test("remove of a missing id is a no-op", () => {
  const model = loaded();
  expect(model.remove(42).size).toBe(0);
  expect(model.ids()).toEqual([1, 2, 3]);
});

test("move reorders within the strip and reports one id", () => {
  const model = loaded();
  expect([...model.move(3, 1)]).toEqual([3]);
  expect(model.ids()).toEqual([1, 3, 2]);
});

test("update changes only the named fields and touches one row", () => {
  const model = loaded();
  const before = { ...model.get(3) };
  expect([...model.update(3, { title: "Renamed" })]).toEqual([3]);
  expect(model.get(3)).toEqual({ ...before, title: "Renamed" });
  expect(model.update(42, { title: "x" }).size).toBe(0);
});

test("activate moves the active flag and reports both rows", () => {
  const model = loaded();
  expect([...model.activate(3)].sort()).toEqual([2, 3]);
  expect(model.get(2)?.active).toBe(false);
  expect(model.get(3)?.active).toBe(true);
});

test("a large window reports only the affected row for each event", () => {
  const model = new TabListModel();
  const tabs = Array.from({ length: 1000 }, (_, i) => tab(i + 1, i));
  expect(model.load(tabs).size).toBe(1000);
  expect(
    handle(model, 1, { type: "updated", windowId: 1, tab: tabs[500], pinnedChanged: false }),
  ).toEqual(new Set([501]));
  expect(handle(model, 1, { type: "removed", windowId: 1, tabId: 2 })).toEqual(new Set([2]));
  expect(model.ids().length).toBe(999);
});

test("events for other windows are ignored", () => {
  const model = loaded();
  expect(handle(model, 1, { type: "removed", windowId: 2, tabId: 3 }).size).toBe(0);
  expect(handle(model, 1, { type: "created", windowId: 2, tab: tab(8, 0) }).size).toBe(0);
  expect(handle(model, 1, { type: "activated", windowId: 2, tabId: 3 }).size).toBe(0);
  expect(model.ids()).toEqual([1, 2, 3]);
});

test("a pin change moves the tab to the pinned part", () => {
  const model = loaded();
  const pinned = tab(3, 0, { pinned: true });
  handle(model, 1, { type: "updated", windowId: 1, tab: pinned, pinnedChanged: true });
  expect(model.ids()).toEqual([3, 1, 2]);
  expect(model.get(3)?.pinned).toBe(true);
});
