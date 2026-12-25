import { describe, expect, test } from "vitest";
import {
  buildTree,
  canDrop,
  moveIndex,
  parentsFromOpeners,
  removeTab,
  reparent,
  visibleRows,
} from "../src/shared/tab-tree";

const tabs = (...ids: number[]) => ids.map((id) => ({ id }));

describe("parentsFromOpeners", () => {
  test("maps each tab with an opener to that opener", () => {
    const map = parentsFromOpeners([
      { id: 1 },
      { id: 2, openerTabId: 1 },
      { id: 3, openerTabId: undefined },
    ]);
    expect([...map]).toEqual([[2, 1]]);
  });

  test("empty input gives an empty map", () => {
    expect(parentsFromOpeners([]).size).toBe(0);
  });
});

describe("buildTree", () => {
  test("empty input gives no rows", () => {
    expect(buildTree([], new Map())).toEqual([]);
  });

  test("orders children under their parent in depth-first order with depth", () => {
    // 1 -> 2 -> 4, 1 -> 3, 5 is a root
    const parents = new Map([
      [2, 1],
      [3, 1],
      [4, 2],
    ]);
    expect(buildTree(tabs(1, 2, 3, 4, 5), parents)).toEqual([
      { id: 1, depth: 0 },
      { id: 2, parentId: 1, depth: 1 },
      { id: 4, parentId: 2, depth: 2 },
      { id: 3, parentId: 1, depth: 1 },
      { id: 5, depth: 0 },
    ]);
  });

  test("keeps the input order of siblings", () => {
    const parents = new Map([
      [3, 1],
      [2, 1],
    ]);
    const ids = buildTree(tabs(1, 3, 2), parents).map((r) => r.id);
    expect(ids).toEqual([1, 3, 2]);
  });

  test("a parent that is not in the list makes the tab a root", () => {
    const rows = buildTree(tabs(2), new Map([[2, 99]]));
    expect(rows).toEqual([{ id: 2, depth: 0 }]);
  });

  test("a tab that is its own parent is a root", () => {
    expect(buildTree(tabs(2), new Map([[2, 2]]))).toEqual([{ id: 2, depth: 0 }]);
  });

  test("breaks a cycle so every tab appears once and the call returns", () => {
    // 1 -> 2 -> 3 -> 1 is a cycle, 4 hangs off 3
    const parents = new Map([
      [1, 3],
      [2, 1],
      [3, 2],
      [4, 3],
    ]);
    const rows = buildTree(tabs(1, 2, 3, 4), parents);
    expect(rows.map((r) => r.id).sort()).toEqual([1, 2, 3, 4]);
    expect(rows.filter((r) => r.depth === 0)).toHaveLength(1);
  });

  test("handles 1000 tabs in one chain without recursion limits", () => {
    const ids = Array.from({ length: 1000 }, (_, i) => i + 1);
    const parents = new Map(ids.slice(1).map((id) => [id, id - 1]));
    const rows = buildTree(tabs(...ids), parents);
    expect(rows).toHaveLength(1000);
    expect(rows[999]).toEqual({ id: 1000, parentId: 999, depth: 999 });
  });
});

describe("visibleRows", () => {
  const rows = buildTree(
    tabs(1, 2, 3, 4, 5),
    new Map([
      [2, 1],
      [3, 2],
      [4, 1],
    ]),
  );

  test("with nothing collapsed every row is visible", () => {
    expect(visibleRows(rows, new Set())).toHaveLength(5);
  });

  test("collapsing a branch hides all its descendants but not its siblings", () => {
    expect(visibleRows(rows, new Set([2])).map((r) => r.id)).toEqual([1, 2, 4, 5]);
  });

  test("collapsing the root hides the whole subtree", () => {
    expect(visibleRows(rows, new Set([1])).map((r) => r.id)).toEqual([1, 5]);
  });

  test("empty input gives no rows", () => {
    expect(visibleRows([], new Set([1]))).toEqual([]);
  });

  test("1000 tabs with every other tab collapsed stays linear and correct", () => {
    const ids = Array.from({ length: 1000 }, (_, i) => i + 1);
    const big = buildTree(tabs(...ids), new Map(ids.slice(1).map((id) => [id, id - 1])));
    expect(visibleRows(big, new Set([1])).map((r) => r.id)).toEqual([1]);
    expect(visibleRows(big, new Set())).toHaveLength(1000);
  });
});

describe("removeTab", () => {
  test("children of a closed tab become roots", () => {
    const parents = new Map([
      [2, 1],
      [3, 2],
    ]);
    const next = removeTab(parents, 2);
    expect([...next]).toEqual([]);
    expect(buildTree(tabs(1, 3), next)).toEqual([
      { id: 1, depth: 0 },
      { id: 3, depth: 0 },
    ]);
  });

  test("does not change the input map", () => {
    const parents = new Map([[2, 1]]);
    removeTab(parents, 1);
    expect(parents.get(2)).toBe(1);
  });
});

describe("canDrop and reparent", () => {
  const parents = new Map([
    [2, 1],
    [3, 2],
  ]);

  test("dropping a tab onto itself is rejected", () => {
    expect(canDrop(parents, 2, 2)).toBe(false);
    expect(reparent(parents, 2, 2)).toBeUndefined();
  });

  test("dropping a tab onto its own descendant is rejected", () => {
    expect(canDrop(parents, 1, 3)).toBe(false);
    expect(canDrop(parents, 1, 2)).toBe(false);
    expect(reparent(parents, 1, 3)).toBeUndefined();
  });

  test("dropping onto an unrelated tab or the root is allowed", () => {
    expect(canDrop(parents, 3, 1)).toBe(true);
    expect(canDrop(parents, 2, undefined)).toBe(true);
    expect(reparent(parents, 3, 1)).toEqual(
      new Map([
        [2, 1],
        [3, 1],
      ]),
    );
    expect(reparent(parents, 2, undefined)).toEqual(new Map([[3, 2]]));
  });

  test("reparent does not mutate its input", () => {
    reparent(parents, 3, 1);
    expect(parents.get(3)).toBe(2);
  });

  test("a cycle in stored data does not loop forever", () => {
    const cyclic = new Map([
      [1, 2],
      [2, 1],
    ]);
    expect(canDrop(cyclic, 3, 1)).toBe(true);
  });

  test("a 1000-tab chain is checked without quadratic work", () => {
    const ids = Array.from({ length: 1000 }, (_, i) => i + 1);
    const chain = new Map(ids.slice(1).map((id) => [id, id - 1]));
    expect(canDrop(chain, 1, 1000)).toBe(false);
    expect(canDrop(chain, 1000, 1)).toBe(true);
  });
});

describe("moveIndex", () => {
  test("moving down accounts for the removed tab", () => {
    // list [a b c d], move a to just before d (slot 3): ends at index 2
    expect(moveIndex(0, 3)).toBe(2);
  });

  test("moving up keeps the slot", () => {
    expect(moveIndex(3, 1)).toBe(1);
  });

  test("moving to its own slot or the one after keeps the index", () => {
    expect(moveIndex(2, 2)).toBe(2);
    expect(moveIndex(2, 3)).toBe(2);
  });
});
