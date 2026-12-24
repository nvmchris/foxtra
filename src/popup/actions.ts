/** A button a feature adds to the toolbar popup (used by the quick actions issue). */
export interface PopupAction {
  id: string;
  label: string;
  run(): void | Promise<void>;
  available?(): Promise<{ ok: true } | { ok: false; reason: string }>;
}

/** A block a feature adds under its name in the toolbar popup. */
export interface PopupSection {
  title: string;
  render(el: HTMLElement): void | Promise<void>;
}
