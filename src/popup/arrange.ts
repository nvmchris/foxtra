import { t } from "../shared/i18n";
import { keyOf, ordered, type PopupLayout, type Row } from "./layout";
import type { Entry } from "./render";

/** Every action of the enabled features, in saved order, hidden ones included. */
export function rowsOf(entries: Entry[], layout: PopupLayout): Row[] {
  const items = entries.flatMap((entry) =>
    entry.actions.map(({ action }) => {
      const key = keyOf(entry.id, action.id);
      return { key, label: action.label, hidden: layout.hidden.includes(key) };
    }),
  );
  return ordered(items, layout);
}

type Control = "up" | "down" | "hide";
type Controls = Record<Control, HTMLElement>;

/**
 * Keyboard-first editor: each row has Move up, Move down and Hide. After a change the same
 * control of the same row keeps focus, and the new position is announced.
 */
export function renderArrange(
  root: HTMLElement,
  rows: Row[],
  save: (rows: Row[]) => Promise<void>,
  doc: Document,
) {
  let current = rows;
  const live = doc.createElement("p");
  // No "status" class: popup.css hides it while empty, and a hidden live region is not announced.
  live.setAttribute("aria-live", "polite");
  const list = doc.createElement("ol");

  const draw = (focus?: { key: string; control: Control }) => {
    const controls = new Map<string, Controls>();
    const items: HTMLElement[] = [];
    current.forEach((row, index) => {
      const item = doc.createElement("li");
      const label = doc.createElement("p");
      label.textContent = row.label;
      const up = button(
        doc,
        t("moveUp"),
        t("labelledAction", t("moveUp"), row.label),
        index === 0,
        () => move(row, -1),
      );
      const down = button(
        doc,
        t("moveDown"),
        t("labelledAction", t("moveDown"), row.label),
        index === current.length - 1,
        () => move(row, 1),
      );
      const hide = doc.createElement("input");
      hide.type = "checkbox";
      hide.checked = row.hidden;
      hide.setAttribute("aria-label", t("labelledAction", t("hide"), row.label));
      hide.addEventListener("change", () => setHidden(row, hide.checked));
      const hideLabel = doc.createElement("label");
      hideLabel.append(hide, t("hideLabel"));
      item.append(label, up, down, hideLabel);
      controls.set(row.key, { up, down, hide });
      items.push(item);
    });
    list.replaceChildren(...items);
    if (focus) controls.get(focus.key)?.[focus.control].focus();
  };

  const change = (next: Row[], focus: { key: string; control: Control }, message: string) => {
    current = next;
    draw(focus);
    live.textContent = message;
    save(next).catch(() => {
      live.textContent = t("changeNotSaved");
    });
  };

  const move = (row: Row, delta: -1 | 1) => {
    const from = current.findIndex((item) => item.key === row.key);
    const to = from + delta;
    const control: Control = delta < 0 ? "up" : "down";
    if (to < 0 || to >= current.length) {
      live.textContent = t(delta < 0 ? "alreadyFirst" : "alreadyLast", row.label);
      return;
    }
    const next = [...current];
    [next[from], next[to]] = [next[to], next[from]];
    change(
      next,
      { key: row.key, control },
      t("movedToPosition", row.label, to + 1, current.length),
    );
  };

  const setHidden = (row: Row, hidden: boolean) => {
    const next = current.map((item) => (item.key === row.key ? { ...item, hidden } : item));
    change(
      next,
      { key: row.key, control: "hide" },
      t(hidden ? "actionHidden" : "actionShown", row.label),
    );
  };

  if (current.length === 0) {
    const empty = doc.createElement("p");
    empty.textContent = t("noActions");
    root.replaceChildren(empty);
    return;
  }
  // Only the list is redrawn: a live region that is re-inserted may not be announced.
  root.replaceChildren(list, live);
  draw();
}

function button(doc: Document, text: string, name: string, atEdge: boolean, onClick: () => void) {
  const el = doc.createElement("button");
  el.type = "button";
  el.textContent = text;
  el.setAttribute("aria-label", name);
  // aria-disabled, not disabled: a disabled button loses focus, and focus must stay on the row.
  el.setAttribute("aria-disabled", String(atEdge));
  el.addEventListener("click", onClick);
  return el;
}
