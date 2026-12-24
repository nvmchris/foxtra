const TEXT_FIELDS = "input:not([type=checkbox]), select, textarea, [contenteditable]";
const ITEMS = "button:not([disabled]), a[href], input[type=checkbox]:not([disabled])";

/** The index to focus after an arrow key, wrapping at both ends, or null for other keys. */
export function nextIndex(key: string, current: number, count: number): number | null {
  if (count === 0) return null;
  if (key === "ArrowDown") return current < 0 ? 0 : (current + 1) % count;
  if (key === "ArrowUp") return current < 0 ? count - 1 : (current - 1 + count) % count;
  return null;
}

/**
 * Moves focus between the popup's buttons, links and checkboxes with the arrow keys. Looked up on every key press,
 * so sections added later are included. Text fields keep their keys, and Enter, Tab and Escape are untouched.
 */
export function initKeyboardNavigation(doc: Document) {
  doc.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const active = doc.activeElement;
    if (active?.matches(TEXT_FIELDS)) return;
    const items = [...doc.querySelectorAll<HTMLElement>(ITEMS)].filter(
      (el) => !el.closest("[hidden]"),
    );
    const next = nextIndex(event.key, items.indexOf(active as HTMLElement), items.length);
    if (next === null) return;
    event.preventDefault();
    items[next].focus();
  });
}
