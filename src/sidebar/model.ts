// Pure state for the tab sidebar: no DOM and no browser.* calls. Tests live in test/sidebar-model.test.ts.

export interface TabRow {
  id: number;
  pinned: boolean;
  active: boolean;
  audible: boolean;
  title: string;
  url: string;
}

export type TabInfo = TabRow & { index: number };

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

  get(id: number): TabRow | undefined {
    return this.rows.get(id);
  }

  ids(): readonly number[] {
    return this.order;
  }

  /** The id shown after `id` in the strip, if any. */
  nextOf(id: number): number | undefined {
    const at = this.order.indexOf(id);
    return at < 0 ? undefined : this.order[at + 1];
  }

  load(tabs: TabInfo[]): Set<number> {
    const sorted = [...tabs].sort((a, b) => a.index - b.index);
    this.rows = new Map(sorted.map((tab) => [tab.id, toRow(tab)]));
    this.order = sorted.map((tab) => tab.id);
    this.activeId = sorted.find((tab) => tab.active)?.id;
    return new Set(this.order);
  }

  /** Inserts the tab at its index, or replaces the row if it is already known. */
  add(tab: TabInfo): Set<number> {
    const changed = this.remove(tab.id);
    this.rows.set(tab.id, toRow(tab));
    this.order.splice(clamp(tab.index, this.order.length), 0, tab.id);
    if (tab.active) this.activeId = tab.id;
    return changed.add(tab.id);
  }

  remove(id: number): Set<number> {
    const at = this.order.indexOf(id);
    if (at < 0) return new Set();
    this.order.splice(at, 1);
    this.rows.delete(id);
    if (this.activeId === id) this.activeId = undefined;
    return new Set([id]);
  }

  move(id: number, toIndex: number): Set<number> {
    const at = this.order.indexOf(id);
    if (at < 0) return new Set();
    this.order.splice(at, 1);
    this.order.splice(clamp(toIndex, this.order.length), 0, id);
    return new Set([id]);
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
