// Moving a branch of the tab tree, for drag and drop and the Alt+Arrow keys. Pure.
import type { ViewRow } from "./model";

export type Where = "before" | "after" | "inside";

export interface Move {
  /** The tabs that get a new parent; their branches come along. */
  roots: number[];
  parentId: number | undefined;
  /** The whole branch, and the group it ends up in (-1 for none). */
  ids: number[];
  groupId: number;
  /** Where the first of `ids` ends up in the strip; the rest follow it. */
  start: number;
  /** `tabs.move` calls, to run in this order. */
  moves: { id: number; index: number }[];
}

/**
 * Plans moving `ids` and everything under them next to or into `targetId`. `order` is the tab strip.
 * Returns undefined for a drop into the moved branch itself or across the pinned boundary.
 */
export function planMove(
  view: readonly ViewRow[],
  order: readonly number[],
  ids: readonly number[],
  targetId: number,
  where: Where,
): Move | undefined {
  const wanted = new Set(ids);
  const branch = new Set<number>();
  const roots: ViewRow[] = [];
  // The view is depth first, so a parent is seen before its children.
  for (const row of view) {
    if (row.parentId !== undefined && branch.has(row.parentId)) branch.add(row.id);
    else if (wanted.has(row.id)) {
      branch.add(row.id);
      roots.push(row);
    }
  }
  const target = view.find((row) => row.id === targetId);
  // A group header (negative id) is not a place to drop on.
  if (!target || target.id < 0 || !roots.length || branch.has(targetId)) return undefined;
  if (roots.some((row) => row.pinned !== target.pinned)) return undefined;

  const rest = order.filter((id) => !branch.has(id));
  let at = rest.indexOf(targetId);
  if (where !== "before") {
    // Behind the target's whole branch, but ahead of its next sibling.
    const under = new Set([targetId]);
    for (const row of view) {
      if (row.parentId !== undefined && under.has(row.parentId) && !branch.has(row.id))
        under.add(row.id);
    }
    at = Math.max(...[...under].map((id) => rest.indexOf(id))) + 1;
    const next = view
      .slice(view.indexOf(target) + 1)
      .find(
        (row) =>
          row.id >= 0 &&
          row.parentId === target.parentId &&
          row.pinned === target.pinned &&
          !branch.has(row.id),
      );
    if (where === "after" && next) at = Math.min(at, rest.indexOf(next.id));
  }

  const anchor = rest[at];
  const strip = [...order];
  const moves: Move["moves"] = [];
  let previous: number | undefined;
  const moved = order.filter((tab) => branch.has(tab));
  for (const id of moved) {
    const from = strip.indexOf(id);
    strip.splice(from, 1);
    let index = anchor === undefined ? strip.length : strip.indexOf(anchor);
    if (previous !== undefined) index = strip.indexOf(previous) + 1;
    strip.splice(index, 0, id);
    if (index !== from) moves.push({ id, index });
    previous = id;
  }
  return {
    roots: roots.map((row) => row.id),
    parentId: where === "inside" ? targetId : target.parentId,
    ids: moved,
    start: strip.indexOf(moved[0]),
    groupId: target.groupId ?? -1,
    moves,
  };
}

/**
 * Where Alt+Arrow puts the focused tab: Up and Down swap it with a sibling, Right makes it a child
 * of the sibling above, Left moves it out to behind its parent.
 */
export function keyTarget(
  view: readonly ViewRow[],
  moving: readonly number[],
  id: number,
  key: string,
): [number, Where] | undefined {
  const at = view.findIndex((row) => row.id === id);
  const row = view[at];
  if (!row) return undefined;
  if (key === "ArrowLeft") return row.parentId === undefined ? undefined : [row.parentId, "after"];
  const sibling = (other: ViewRow) =>
    other.id >= 0 &&
    other.parentId === row.parentId &&
    other.pinned === row.pinned &&
    !moving.includes(other.id);
  const found =
    key === "ArrowDown"
      ? view.slice(at + 1).find(sibling)
      : view.slice(0, at).filter(sibling).pop();
  if (!found) return undefined;
  if (key === "ArrowDown") return [found.id, "after"];
  return [found.id, key === "ArrowUp" ? "before" : "inside"];
}
