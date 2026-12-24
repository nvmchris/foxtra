// Pure state for the tab sidebar: no DOM and no browser.* calls. Tests live in test/sidebar-model.test.ts.
import { buildTree, type ParentMap, removeTab, reparent, visibleRows } from "../shared/tab-tree";

export interface TabRow {
  id: number;
  pinned: boolean;
  active: boolean;
  audible: boolean;
  title: string;
  url: string;
}

export type TabInfo = TabRow & { index: number };

/** A row in tree order, with what the panel needs to draw it. */
export type ViewRow = TabRow & {
  depth: number;
  parentId?: number;
  hidden: boolean;
  expandable: boolean;
  expanded: boolean;
};

export type TabEvent =
  | { type: "created"; windowId: number; tab: TabInfo }
  | { type: "removed"; windowId: number; tabId: number }
  | { type: "moved"; windowId: number; tabId: number; toIndex: number }
  | { type: "activated"; windowId: number; tabId: number }
  | { type: "updated"; windowId: number; tab: TabInfo; pinnedChanged: boolean };

const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max));

/** Holds the rows of one window in tab strip order. Pinned tabs are always first. */
export class TabListModel {
  private rows = new Map<number, TabRow>();
  private order: number[] = [];
  private activeId: number | undefined;
  // Tab id to the tab that opened it. Children of a closed tab are roots (see removeTab).
  private parents: ParentMap = new Map();
  private collapsed = new Set<number>();

  get(id: number): TabRow | undefined {
    return this.rows.get(id);
  }

  ids(): readonly number[] {
    return this.order;
  }

  /** Every row in tree order: pinned tabs first, then the rest, children right after their parent. */
  view(): ViewRow[] {
    const pinned = this.order.filter((id) => this.rows.get(id)?.pinned).map((id) => ({ id }));
    const rest = this.order.filter((id) => !this.rows.get(id)?.pinned).map((id) => ({ id }));
    const tree = [...buildTree(pinned, this.parents), ...buildTree(rest, this.parents)];
    const shown = new Set(visibleRows(tree, this.collapsed).map((row) => row.id));
    const withChildren = new Set(tree.map((row) => row.parentId));
    return tree.map((row) => ({
      ...(this.rows.get(row.id) as TabRow),
      depth: row.depth,
      parentId: row.parentId,
      hidden: !shown.has(row.id),
      expandable: withChildren.has(row.id),
      expanded: !this.collapsed.has(row.id),
    }));
  }

  /** `parents` holds the links restored from storage; tabs that are not listed are roots. */
  load(tabs: TabInfo[], parents: ParentMap = new Map()): Set<number> {
    const sorted = [...tabs].sort((a, b) => a.index - b.index);
    this.rows = new Map(sorted.map((tab) => [tab.id, toRow(tab)]));
    this.order = sorted.map((tab) => tab.id);
    this.activeId = sorted.find((tab) => tab.active)?.id;
    this.parents = new Map(parents);
    return new Set(this.order);
  }

  /** Inserts the tab at its index, or replaces the row if it is already known. Keeps its links. */
  add(tab: TabInfo): Set<number> {
    this.unlist(tab.id);
    this.rows.set(tab.id, toRow(tab));
    this.order.splice(clamp(tab.index, this.order.length), 0, tab.id);
    if (tab.active) this.activeId = tab.id;
    return new Set([tab.id]);
  }

  /** Closed tab: its children move to the top level. Returns the children too, since they change depth. */
  remove(id: number): Set<number> {
    const changed = this.unlist(id);
    const children = [...this.parents]
      .filter(([, parent]) => parent === id)
      .map(([child]) => child);
    this.parents = removeTab(this.parents, id);
    this.collapsed.delete(id);
    // The children and everything under them move up one level, so their depth changes.
    for (const child of children) {
      for (const row of [child, ...this.descendants(child)]) changed.add(row);
    }
    return changed;
  }

  move(id: number, toIndex: number): Set<number> {
    const at = this.order.indexOf(id);
    if (at < 0) return new Set();
    this.order.splice(at, 1);
    this.order.splice(clamp(toIndex, this.order.length), 0, id);
    return new Set([id]);
  }

  /** Makes `parentId` the opener of `id`, or a root if undefined. Returns nothing if the link is rejected. */
  setParent(id: number, parentId: number | undefined): Set<number> {
    const next = reparent(this.parents, id, parentId);
    if (!next) return new Set();
    const changed = new Set([id, ...this.descendants(id)]);
    const before = this.parents.get(id);
    if (before !== undefined) changed.add(before);
    if (parentId !== undefined) changed.add(parentId);
    this.parents = next;
    return changed;
  }

  /** Collapses or expands a branch. Returns the rows whose visibility or state changed. */
  toggle(id: number): Set<number> {
    if (!this.view().some((row) => row.parentId === id)) return new Set();
    const before = new Map(this.view().map((row) => [row.id, row.hidden]));
    if (this.collapsed.has(id)) this.collapsed.delete(id);
    else this.collapsed.add(id);
    const changed = new Set<number>([id]);
    for (const row of this.view()) if (row.hidden !== before.get(row.id)) changed.add(row.id);
    return changed;
  }

  /** Changes the named fields of one row only. */
  update(id: number, changes: Partial<Omit<TabRow, "id">>): Set<number> {
    const row = this.rows.get(id);
    if (!row) return new Set();
    Object.assign(row, changes);
    return new Set([id]);
  }

  activate(id: number): Set<number> {
    const changed = new Set<number>();
    const previous = this.activeId === undefined ? undefined : this.rows.get(this.activeId);
    if (previous) {
      previous.active = false;
      changed.add(previous.id);
    }
    const row = this.rows.get(id);
    if (row) {
      row.active = true;
      this.activeId = id;
      changed.add(id);
    }
    return changed;
  }

  /** Ids below `id` in tree order: its children and their children. */
  private descendants(id: number): number[] {
    const view = this.view();
    const at = view.findIndex((row) => row.id === id);
    if (at < 0) return [];
    const found: number[] = [];
    for (const row of view.slice(at + 1)) {
      if (row.depth <= view[at].depth) break;
      found.push(row.id);
    }
    return found;
  }

  /** Takes the tab out of the strip and the row map, but keeps its links. */
  private unlist(id: number): Set<number> {
    const at = this.order.indexOf(id);
    if (at < 0) return new Set();
    this.order.splice(at, 1);
    this.rows.delete(id);
    if (this.activeId === id) this.activeId = undefined;
    return new Set([id]);
  }
}

/**
 * The rows that look different in `after`. A change to one tab can move, hide or re-indent others,
 * so the panel compares what it painted with the view instead of trusting the ids of the change.
 */
export function differences(before: readonly ViewRow[], after: readonly ViewRow[]): Set<number> {
  const old = new Map(before.map((row) => [row.id, row]));
  return new Set(
    after
      .filter((row) => {
        const was = old.get(row.id);
        return (
          was?.hidden !== row.hidden ||
          was.depth !== row.depth ||
          was.expandable !== row.expandable ||
          was.expanded !== row.expanded
        );
      })
      .map((row) => row.id),
  );
}

const toRow = ({ id, pinned, active, audible, title, url }: TabRow): TabRow => ({
  id,
  pinned,
  active,
  audible,
  title,
  url,
});

/** Applies one browser event for the window the panel shows; other windows are ignored. */
export function handle(model: TabListModel, windowId: number, event: TabEvent): Set<number> {
  if (event.windowId !== windowId) return new Set();
  switch (event.type) {
    case "created":
      return model.add(event.tab);
    case "removed":
      return model.remove(event.tabId);
    case "moved":
      return model.move(event.tabId, event.toIndex);
    case "activated":
      return model.activate(event.tabId);
    case "updated":
      if (event.pinnedChanged) return model.add(event.tab);
      return model.update(event.tab.id, {
        title: event.tab.title,
        url: event.tab.url,
        audible: event.tab.audible,
      });
  }
}
