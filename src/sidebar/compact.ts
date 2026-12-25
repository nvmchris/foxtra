// Pure DOM helper: takes the sidebar root, so tests can pass a plain object.
export interface CompactRoot {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  style: { setProperty(name: string, value: string): void; removeProperty(name: string): void };
}

/** On sets the attribute that the CSS reads and the row height. Off removes both, so the normal row returns. */
export function applyCompact(root: CompactRoot, on: boolean, height: number) {
  if (on) {
    root.setAttribute("data-compact", "");
    root.style.setProperty("--row-height", `${height}px`);
  } else {
    root.removeAttribute("data-compact");
    root.style.removeProperty("--row-height");
  }
}
