// Pure state for the tab sidebar: no DOM and no browser.* calls. Tests live in test/sidebar-model.test.ts.
import { buildTree, type ParentMap, removeTab, reparent, visibleRows } from "../shared/tab-tree";
import { searchItems } from "../shared/text-search";

export interface TabRow {
  id: number;
  pinned: boolean;
  active: boolean;
  audible: boolean;
  title: string;
  url: string;
  groupId?: number;
  cookieStoreId?: string;
}

export type TabInfo = TabRow & { index: number };

/** A row in tree order, with what the panel needs to draw it. */
export type ViewRow = TabRow & {
  /** Set on the header row of a tab group, whose id is negative (see headerId). */
  color?: string;
  depth: number;
  parentId?: number;
  hidden: boolean;
  expandable: boolean;
  expanded: boolean;
};

export type Groups = ReadonlyMap<number, { title?: string; color: string; collapsed: boolean }>;

/** The row id of a group's header. Negative, so it never collides with a tab id. */
export const headerId = (groupId: number) => -groupId - 2;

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
  // Only set while the sidebar shows groups.
  private groups: Groups = new Map();
  private filter: TabFilter = { text: "", audible: false, pinned: false };
  // Text matches from the last search(); a row added since then waits for the next one.
  private hits = new Set<number>();
  // The tree of the current state. Every change to the fields above drops it.
  private cache: ViewRow[] | undefined;

  get(id: number): TabRow | undefined {
    return this.rows.get(id);
  }

  ids(): readonly number[] {
    return this.order;
  }

  /**
   * Every row in tree order: pinned tabs first, then the rest, children right after their parent.
   * `hidden` is the one rule for what is on screen: the filter if there is one, else the collapsed
   * branches. A filter looks into collapsed branches.
   */
  view(): ViewRow[] {
    this.cache ??= this.build();
    return this.cache;
  }

  private build(): ViewRow[] {
    // Each run of tabs in one group, or outside any, is a tree of its own.
    const segments: { group: number; tabs: { id: number }[] }[] = [];
    const pinned: { id: number }[] = [];
    for (const id of this.order) {
      const row = this.rows.get(id) as TabRow;
      if (row.pinned) {
        pinned.push({ id });
        continue;
      }
      const group = this.groups.has(row.groupId ?? -1) ? (row.groupId as number) : -1;
      const last = segments.at(-1);
      if (last?.group === group) last.tabs.push({ id });
      else segments.push({ group, tabs: [{ id }] });
    }
    const view = this.segment(pinned);
    for (const { group, tabs } of segments) {
      const members = this.segment(tabs);
      const info = this.groups.get(group);
      if (!info) {
        view.push(...members);
        continue;
      }
      const filtering = isFiltering(this.filter);
      for (const row of members) {
        row.depth++;
        if (info.collapsed && !filtering) row.hidden = true;
      }
      view.push(
        {
          id: headerId(group),
          groupId: group,
          title: info.title || "Unnamed group",
          color: info.color,
          url: "",
          pinned: false,
          audible: false,
          active: info.collapsed && members.some((row) => row.active),
          depth: 0,
          hidden: filtering && members.every((row) => row.hidden),
          expandable: true,
          expanded: filtering || !info.collapsed,
        },
        ...members,
      );
    }
    return view;
  }

  private segment(tabs: { id: number }[]): ViewRow[] {
    const tree = buildTree(tabs, this.parents);
    const filtering = isFiltering(this.filter);
    const shown = new Set(visibleRows(tree, this.collapsed).map((row) => row.id));
    const withChildren = new Set(tree.map((row) => row.parentId));
    return tree.map((node) => {
      const row = this.rows.get(node.id) as TabRow;
      return {
        ...row,
        depth: node.depth,
        parentId: node.parentId,
        hidden: filtering ? !matches(row, this.filter, this.hits) : !shown.has(node.id),
        expandable: withChildren.has(node.id),
        expanded: filtering || !this.collapsed.has(node.id),
      };
    });
  }

  setGroups(groups: Groups): Set<number> {
    const before = this.view();
    this.groups = groups;
    this.cache = undefined;
    return differences(before, this.view());
  }

  /** Sets the filter, or searches again with the current one. Returns the rows that changed. */
  search(filter: TabFilter = this.filter): Set<number> {
    const before = this.view();
    this.filter = filter;
    this.hits = textHits([...this.rows.values()], filter.text);
    this.cache = undefined;
    return differences(before, this.view());
  }

  /** `parents` holds the links restored from storage; tabs that are not listed are roots. */
  load(tabs: TabInfo[], parents: ParentMap = new Map()): Set<number> {
    const sorted = [...tabs].sort((a, b) => a.index - b.index);
    this.rows = new Map(sorted.map((tab) => [tab.id, toRow(tab)]));
    this.order = sorted.map((tab) => tab.id);
    this.activeId = sorted.find((tab) => tab.active)?.id;
    this.parents = new Map(parents);
    this.cache = undefined;
    return new Set(this.order);
  }

  /** Inserts the tab at its index, or replaces the row if it is already known. Keeps its links. */
  add(tab: TabInfo): Set<number> {
    this.unlist(tab.id);
    this.rows.set(tab.id, toRow(tab));
    this.order.splice(clamp(tab.index, this.order.length), 0, tab.id);
    if (tab.active) this.activeId = tab.id;
    this.cache = undefined;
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
    this.cache = undefined;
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
    this.cache = undefined;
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
    this.cache = undefined;
    return changed;
  }

  /** Collapses or expands a branch. Does nothing while filtering, which shows every match. */
  toggle(id: number): Set<number> {
    const before = this.view();
    if (isFiltering(this.filter) || !before.some((row) => row.parentId === id)) return new Set();
    if (this.collapsed.has(id)) this.collapsed.delete(id);
    else this.collapsed.add(id);
    this.cache = undefined;
    return differences(before, this.view()).add(id);
  }

  /** Changes the named fields of one row only. */
  update(id: number, changes: Partial<Omit<TabRow, "id">>): Set<number> {
    const row = this.rows.get(id);
    if (!row) return new Set();
    Object.assign(row, changes);
    this.cache = undefined;
    return new Set([id]);
  }

  activate(id: number): Set<number> {
    const changed = new Set<number>();
    this.cache = undefined;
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
    this.cache = undefined;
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

export const isFiltering = (filter: TabFilter) =>
  filter.text.trim() !== "" || filter.audible || filter.pinned;

export interface TabFilter {
  text: string;
  audible: boolean;
  pinned: boolean;
}

/**
 * Ids of the rows whose title or url match the text. Search all rows at once: the matcher allows
 * typos only for a word that no row contains, so one row changing can change the others' result.
 */
export function textHits(rows: readonly TabRow[], text: string): Set<number> {
  return new Set(searchItems(rows, text, (r) => [r.title, r.url]).map((r) => r.id));
}

/** True when the row passes every active filter. `hits` comes from textHits, so order is kept. */
export function matches(row: TabRow, filter: TabFilter, hits: ReadonlySet<number>): boolean {
  if (filter.audible && !row.audible) return false;
  if (filter.pinned && !row.pinned) return false;
  return !filter.text.trim() || hits.has(row.id);
}

/** Runs `run` once, `ms` after the first call. Later calls join it, so a stream cannot starve it. */
export function coalesce(run: () => void, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const call = () => {
    timer ??= setTimeout(() => {
      timer = undefined;
      run();
    }, ms);
  };
  call.cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  return call;
}

/** Writes the latest text after a pause, and only if it differs. Empty text clears at once. */
export function announcer(write: (text: string) => void, ms: number) {
  let next = "";
  let said = "";
  const flush = coalesce(() => {
    if (next === said) return;
    said = next;
    write(said);
  }, ms);
  return (text: string) => {
    next = text;
    if (text) return flush();
    flush.cancel();
    said = "";
    write(said);
  };
}

const toRow = ({
  id,
  pinned,
  active,
  audible,
  title,
  url,
  groupId,
  cookieStoreId,
}: TabRow): TabRow => ({
  id,
  pinned,
  active,
  audible,
  title,
  url,
  groupId,
  cookieStoreId,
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
        groupId: event.tab.groupId,
      });
  }
}
