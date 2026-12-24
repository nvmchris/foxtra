import { expect, test } from "vitest";
import { Selection } from "../src/sidebar/selection";

// Model order: pinned 1 and 2, then the rest.
const order = [1, 2, 3, 4, 5, 6];

const picked = (selection: Selection) => selection.ordered(order);

test("a plain click replaces the selection", () => {
  const selection = new Selection();
  selection.replace(3);
  expect([...selection.replace(5)].sort()).toEqual([3, 5]);
  expect(picked(selection)).toEqual([5]);
});

test("ctrl or cmd click toggles one tab and leaves the rest", () => {
  const selection = new Selection();
  selection.replace(3);
  expect([...selection.toggle(5)]).toEqual([5]);
  expect(picked(selection)).toEqual([3, 5]);
  expect([...selection.toggle(3)]).toEqual([3]);
  expect(picked(selection)).toEqual([5]);
});

test("shift click selects the range from the anchor in model order, in either direction", () => {
  const selection = new Selection();
  selection.replace(2);
  selection.range(order, 5);
  expect(picked(selection)).toEqual([2, 3, 4, 5]);
  selection.range(order, 1);
  expect(picked(selection)).toEqual([1, 2]);
});

test("a shift range crosses the pinned boundary", () => {
  const selection = new Selection();
  selection.replace(1);
  selection.range(order, 3);
  expect(picked(selection)).toEqual([1, 2, 3]);
});

test("shrinking a shift range keeps the same anchor", () => {
  const selection = new Selection();
  selection.replace(2);
  selection.range(order, 6);
  selection.range(order, 3);
  expect(picked(selection)).toEqual([2, 3]);
});

test("a range without an anchor starts at the focused row", () => {
  const selection = new Selection();
  expect(selection.anchorOr(4)).toBe(4);
  selection.range(order, 6, selection.anchorOr(4));
  expect(picked(selection)).toEqual([4, 5, 6]);
});

test("a removed tab leaves the selection, and a removed anchor is forgotten", () => {
  const selection = new Selection();
  selection.replace(2);
  selection.toggle(4);
  expect([...selection.drop(4)]).toEqual([4]);
  expect(picked(selection)).toEqual([2]);
  expect(selection.drop(9).size).toBe(0);
  selection.drop(2);
  expect(selection.size).toBe(0);
});

test("a removed anchor is forgotten, so the next range starts at the focused row", () => {
  const selection = new Selection();
  selection.replace(2);
  selection.drop(2);
  expect(selection.anchorOr(6)).toBe(6);
});

test("clear empties the selection and reports the old members", () => {
  const selection = new Selection();
  selection.range(order, 3, 1);
  expect([...selection.clear()].sort()).toEqual([1, 2, 3]);
  expect(selection.size).toBe(0);
  expect(selection.clear().size).toBe(0);
});

test("actions list the selected ids in model order, not click order", () => {
  const selection = new Selection();
  selection.replace(6);
  selection.toggle(1);
  expect(picked(selection)).toEqual([1, 6]);
  expect(selection.has(6)).toBe(true);
});
