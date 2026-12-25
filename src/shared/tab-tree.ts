/** Tab id to parent tab id. Stored data may be stale or cyclic; the functions below tolerate that. */
export type ParentMap = ReadonlyMap<number, number>;

export interface TreeRow {
  id: number;
  parentId?: number;
  depth: number;
}

/** Tabs with an id, as in `browser.tabs.Tab` after the id check. */
type TabId = { id: number };

/** Parent links from `openerTabId`, for tabs that have an opener. */
export function parentsFromOpeners(
  tabs: ReadonlyArray<TabId & { openerTabId?: number }>,
): Map<number, number> {
  const parents = new Map<number, number>();
  for (const tab of tabs) {
    if (tab.openerTabId !== undefined) parents.set(tab.id, tab.openerTabId);
  }
  return parents;
}

/** Links that point to a listed tab, without self links and without cycles. */
function validParents(tabs: ReadonlyArray<TabId>, parents: ParentMap): Map<number, number> {
  const ids = new Set(tabs.map((tab) => tab.id));
  const links = new Map<number, number>();
  for (const [id, parent] of parents) {
    if (ids.has(id) && ids.has(parent) && parent !== id) links.set(id, parent);
  }
  // Follow each chain once. Reaching a node on the current chain means a cycle: cut its last link.
  const state = new Map<number, "open" | "done">();
  for (const start of ids) {
    const chain: number[] = [];
    let current: number | undefined = start;
    while (current !== undefined && !state.has(current)) {
      state.set(current, "open");
      chain.push(current);
      current = links.get(current);
    }
    if (current !== undefined && state.get(current) === "open") {
      links.delete(chain[chain.length - 1]);
    }
    for (const id of chain) state.set(id, "done");
  }
  return links;
}

/** Depth-first rows in tab order. Tabs with a missing, self or cyclic parent become roots. */
export function buildTree(tabs: ReadonlyArray<TabId>, parents: ParentMap): TreeRow[] {
  const links = validParents(tabs, parents);
  const roots: number[] = [];
  const children = new Map<number, number[]>();
  for (const tab of tabs) {
    const parent = links.get(tab.id);
    if (parent === undefined) {
      roots.push(tab.id);
    } else {
      const siblings = children.get(parent) ?? [];
      siblings.push(tab.id);
      children.set(parent, siblings);
    }
  }
  const rows: TreeRow[] = [];
  const stack: Array<TreeRow & { id: number }> = roots.reverse().map((id) => ({ id, depth: 0 }));
  for (let entry = stack.pop(); entry; entry = stack.pop()) {
    const { id, depth, parentId } = entry;
    rows.push(parentId === undefined ? { id, depth } : { id, parentId, depth });
    for (const child of (children.get(id) ?? []).reverse()) {
      stack.push({ id: child, depth: depth + 1, parentId: id });
    }
  }
  return rows;
}

/** Rows that are not under a collapsed row. */
export function visibleRows(
  rows: ReadonlyArray<TreeRow>,
  collapsed: ReadonlySet<number>,
): TreeRow[] {
  const visible: TreeRow[] = [];
  let hiddenBelow: number | undefined;
  for (const row of rows) {
    if (hiddenBelow !== undefined && row.depth > hiddenBelow) continue;
    hiddenBelow = undefined;
    visible.push(row);
    if (collapsed.has(row.id)) hiddenBelow = row.depth;
  }
  return visible;
}

/** Parent map without a closed tab: it and its children become roots. Input is not changed. */
export function removeTab(parents: ParentMap, id: number): Map<number, number> {
  const next = new Map<number, number>();
  for (const [child, parent] of parents) {
    if (child !== id && parent !== id) next.set(child, parent);
  }
  return next;
}

/** False if `parentId` is the tab itself or one of its descendants. Walks up with a cycle guard. */
export function canDrop(parents: ParentMap, dragId: number, parentId: number | undefined): boolean {
  const seen = new Set<number>();
  for (
    let current = parentId;
    current !== undefined && !seen.has(current);
    current = parents.get(current)
  ) {
    if (current === dragId) return false;
    seen.add(current);
  }
  return true;
}

/** New parent map with `dragId` under `parentId` (undefined for root), or undefined if the drop is rejected. */
export function reparent(
  parents: ParentMap,
  dragId: number,
  parentId: number | undefined,
): Map<number, number> | undefined {
  if (!canDrop(parents, dragId, parentId)) return undefined;
  const next = new Map(parents);
  if (parentId === undefined) next.delete(dragId);
  else next.set(dragId, parentId);
  return next;
}

/** Final index after moving a tab from `from` to the gap before `to` (both in the current list). */
export function moveIndex(from: number, to: number): number {
  return from < to ? to - 1 : to;
}
