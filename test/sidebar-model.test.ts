import { expect, test, vi } from "vitest";
import {
  announcer,
  coalesce,
  differences,
  handle,
  matches,
  type TabFilter,
  type TabInfo,
  TabListModel,
  type TabRow,
  textHits,
} from "../src/sidebar/model";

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

const chain = () => {
  const model = new TabListModel();
  model.load([tab(1, 0), tab(2, 1), tab(3, 2)]);
  return model;
};
const shape = (model: TabListModel) => model.view().map((row) => [row.id, row.depth]);

test("a child is placed right after its opener, not at its strip index", () => {
  const model = chain();
  expect([...model.setParent(3, 1)].sort()).toEqual([1, 3]);
  expect(shape(model)).toEqual([
    [1, 0],
    [3, 1],
    [2, 0],
  ]);
});

test("a link that would make a cycle is rejected", () => {
  const model = chain();
  model.setParent(2, 1);
  model.setParent(3, 2);
  expect(model.setParent(1, 3).size).toBe(0);
  expect(shape(model)).toEqual([
    [1, 0],
    [2, 1],
    [3, 2],
  ]);
});

test("collapsing a branch hides its descendants and expanding shows them again", () => {
  const model = chain();
  model.setParent(2, 1);
  model.setParent(3, 2);
  expect([...model.toggle(1)].sort()).toEqual([1, 2, 3]);
  expect(model.view().map((row) => [row.id, row.hidden, row.expanded])).toEqual([
    [1, false, false],
    [2, true, true],
    [3, true, true],
  ]);
  expect([...model.toggle(1)].sort()).toEqual([1, 2, 3]);
  expect(model.view().every((row) => !row.hidden)).toBe(true);
});

test("a tab without children cannot be collapsed", () => {
  const model = chain();
  expect(model.toggle(3).size).toBe(0);
});

test("closing a parent makes its children top-level, with their own children kept", () => {
  const model = chain();
  model.setParent(2, 1);
  model.setParent(3, 2);
  expect(shape(model)).toEqual([
    [1, 0],
    [2, 1],
    [3, 2],
  ]);
  expect([...model.remove(1)].sort()).toEqual([1, 2, 3]);
  expect(shape(model)).toEqual([
    [2, 0],
    [3, 1],
  ]);
});

test("a restored tree is rebuilt from the stored parents", () => {
  const model = new TabListModel();
  model.load([tab(1, 0), tab(2, 1), tab(3, 2)], new Map([[3, 1]]));
  expect(shape(model)).toEqual([
    [1, 0],
    [3, 1],
    [2, 0],
  ]);
});

test("a pin change that keeps the pin state keeps the tab under its opener", () => {
  const model = chain();
  model.setParent(3, 1);
  handle(model, 1, { type: "updated", windowId: 1, tab: tab(3, 2), pinnedChanged: true });
  expect(shape(model)).toEqual([
    [1, 0],
    [3, 1],
    [2, 0],
  ]);
});

test("rows that a change to another tab moved, showed or re-indented are reported", () => {
  const model = new TabListModel();
  model.load([tab(1, 0), tab(2, 1)], new Map([[2, 1]]));
  model.toggle(1);
  let before = model.view();
  // Pinning a collapsed parent leaves the child as a visible top level row.
  model.add(tab(1, 0, { pinned: true }));
  expect([...differences(before, model.view())]).toContain(2);
  model.add(tab(1, 0));
  before = model.view();
  // Closing the last child takes the branch sign off the parent.
  model.remove(2);
  expect([...differences(before, model.view())]).toContain(1);
});

const none: TabFilter = { text: "", audible: false, pinned: false };
const row = (extra: Partial<TabRow> = {}): TabRow => ({
  id: 1,
  pinned: false,
  active: false,
  audible: false,
  title: "Inbox - Mail",
  url: "https://mail.example.com/inbox",
  ...extra,
});
const passes = (r: TabRow, filter: TabFilter) => matches(r, filter, textHits([r], filter.text));

test("an empty filter matches every row, including rows without a title", () => {
  expect(passes(row(), none)).toBe(true);
  expect(passes(row({ title: "", url: "" }), none)).toBe(true);
  expect(passes(row(), { ...none, text: "   " })).toBe(true);
});

test("text matches the title or the url, case-insensitively", () => {
  expect(passes(row(), { ...none, text: "INBOX" })).toBe(true);
  expect(passes(row(), { ...none, text: "example" })).toBe(true);
  expect(passes(row(), { ...none, text: "calendar" })).toBe(false);
});

test("every word of the text must match", () => {
  expect(passes(row(), { ...none, text: "mail inbox" })).toBe(true);
  expect(passes(row(), { ...none, text: "mail calendar" })).toBe(false);
});

test("an audible filter keeps only audible rows", () => {
  const audio = { ...none, audible: true };
  expect(passes(row({ audible: true }), audio)).toBe(true);
  expect(passes(row({ audible: false }), audio)).toBe(false);
});

test("a pinned filter keeps only pinned rows", () => {
  const pinned = { ...none, pinned: true };
  expect(passes(row({ pinned: true }), pinned)).toBe(true);
  expect(passes(row({ pinned: false }), pinned)).toBe(false);
});

test("combined filters must all pass", () => {
  const both = { text: "mail", audible: true, pinned: true };
  expect(passes(row({ audible: true, pinned: true }), both)).toBe(true);
  expect(passes(row({ audible: true, pinned: false }), both)).toBe(false);
  expect(passes(row({ audible: false, pinned: true }), both)).toBe(false);
  expect(passes(row({ audible: true, pinned: true }), { ...both, text: "calendar" })).toBe(false);
});

test("a query made only of accents or marks matches nothing", () => {
  expect(passes(row(), { ...none, text: "\u0301" })).toBe(false);
});

test("a row with no title or url never matches text and never throws", () => {
  expect(passes(row({ title: "", url: "" }), { ...none, text: "mail" })).toBe(false);
});

test("typo matching is judged over all rows, not row by row", () => {
  const rows = [row({ id: 1, title: "Docs", url: "" }), row({ id: 2, title: "Dogs", url: "" })];
  expect([...textHits(rows, "docs")]).toEqual([1]);
  // Once the literal match is gone, the typo match comes back.
  expect([...textHits(rows.slice(1), "docs")]).toEqual([2]);
});

test("many calls in a row run the job once, and a steady stream cannot starve it", () => {
  vi.useFakeTimers();
  const run = vi.fn();
  const later = coalesce(run, 200);
  for (let i = 0; i < 100; i++) later();
  expect(run).not.toHaveBeenCalled();
  vi.advanceTimersByTime(150);
  later();
  vi.advanceTimersByTime(50);
  expect(run).toHaveBeenCalledTimes(1);
  later();
  later.cancel();
  vi.advanceTimersByTime(1000);
  expect(run).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});

test("the count is announced after a pause and only when it changes", () => {
  vi.useFakeTimers();
  const write = vi.fn();
  const say = announcer(write, 500);
  say("2 matching tabs");
  say("3 matching tabs");
  expect(write).not.toHaveBeenCalled();
  vi.advanceTimersByTime(500);
  expect(write.mock.calls).toEqual([["3 matching tabs"]]);
  say("3 matching tabs");
  vi.advanceTimersByTime(500);
  say("4 matching tabs");
  say("3 matching tabs");
  vi.advanceTimersByTime(500);
  expect(write).toHaveBeenCalledTimes(1);
  // Clearing is immediate and drops what was waiting.
  say("5 matching tabs");
  say("");
  vi.advanceTimersByTime(500);
  expect(write.mock.calls.slice(1)).toEqual([[""]]);
  vi.useRealTimers();
});
