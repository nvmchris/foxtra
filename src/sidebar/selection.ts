// Which tabs the panel has selected. Holds ids, not indices, so moving a tab does not change the selection.
// Each method returns the ids whose selected state changed, so the panel can repaint only those rows.

export class Selection {
  private ids = new Set<number>();
  private anchor: number | undefined;

  get size(): number {
    return this.ids.size;
  }

  has(id: number): boolean {
    return this.ids.has(id);
  }

  list(): number[] {
    return [...this.ids];
  }

  /** The selected ids in the order given, for example the model order, so actions run top to bottom. */
  ordered(order: readonly number[]): number[] {
    return order.filter((id) => this.ids.has(id));
  }

  /** Plain click: selects only this tab. */
  replace(id: number): Set<number> {
    return this.apply([id], id);
  }

  /** Ctrl or Cmd click: adds or removes this tab. */
  toggle(id: number): Set<number> {
    const next = new Set(this.ids);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return this.apply(next, id);
  }

  /** Shift click or Shift+Arrow: selects everything between the anchor and `id` in model order. */
  range(order: readonly number[], id: number, from = this.anchor ?? id): Set<number> {
    const a = order.indexOf(from);
    const b = order.indexOf(id);
    if (a < 0 || b < 0) return this.replace(id);
    return this.apply(order.slice(Math.min(a, b), Math.max(a, b) + 1), from);
  }

  /** The anchor for a range that starts at the focused row when nothing is selected yet. */
  anchorOr(id: number): number {
    return this.anchor ?? id;
  }

  /** A tab that was closed leaves the selection. */
  drop(id: number): Set<number> {
    if (this.anchor === id) this.anchor = undefined;
    if (!this.ids.has(id)) return new Set();
    const next = new Set(this.ids);
    next.delete(id);
    return this.apply(next, this.anchor);
  }

  clear(): Set<number> {
    return this.apply([], undefined);
  }

  private apply(next: Iterable<number>, anchor: number | undefined): Set<number> {
    const after = new Set(next);
    const changed = new Set<number>();
    for (const id of this.ids) if (!after.has(id)) changed.add(id);
    for (const id of after) if (!this.ids.has(id)) changed.add(id);
    this.ids = after;
    this.anchor = anchor;
    return changed;
  }
}
