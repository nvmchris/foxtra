import type { Control } from "../core/feature";
import { t } from "../shared/i18n";

/** Text for a stored value or a rejected draft. A list shows one item per line. */
const asText = (value: unknown) =>
  Array.isArray(value) ? value.join("\n") : value === undefined ? "" : String(value);

/**
 * One setting row: the control for its type and an error line tied to it.
 * `save` gets the raw input and resolves to the error to show, or undefined once saved.
 * `show` puts the stored value in; typed text survives unless that value changed.
 */
export function settingRow(
  key: string,
  control: Control,
  save: (raw: unknown) => Promise<string | undefined>,
) {
  const row = document.createElement("div");
  row.className = "setting";
  const note = document.createElement("p");
  note.className = "field-error";
  note.id = `err-${key}`;
  note.setAttribute("role", "status");
  // The stored value as text; nothing can be edited or saved before it is known.
  let stored: string | undefined;
  let invalid = false;

  let target: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  let read: () => unknown;
  let saveOn: string[];
  if (control.type === "switch") {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.setAttribute("role", "switch");
    // On/Off is written as text too, so the state is not shown by color alone.
    const state = document.createElement("span");
    state.className = "state";
    const write = () => (state.textContent = t(box.checked ? "on" : "off"));
    box.addEventListener("change", write);
    box.addEventListener("show", write);
    const label = document.createElement("label");
    label.append(box, ` ${control.label} `, state);
    row.append(label);
    target = box;
    read = () => box.checked;
    saveOn = ["change"];
  } else {
    const label = document.createElement("label");
    label.textContent = control.label;
    if (control.type === "select") {
      const select = document.createElement("select");
      select.append(...control.options.map((option) => new Option(option, option)));
      target = select;
      saveOn = ["change"];
    } else if (control.type === "list") {
      target = document.createElement("textarea");
      target.dir = "auto";
      saveOn = ["blur"];
    } else {
      const input = document.createElement("input");
      input.type = control.type === "number" ? "number" : "text";
      if (control.type === "number") {
        if (control.min !== undefined) input.min = String(control.min);
        if (control.max !== undefined) input.max = String(control.max);
      }
      if (control.type !== "number") input.dir = "auto";
      target = input;
      saveOn = ["blur", "keydown"];
    }
    target.id = key;
    label.htmlFor = key;
    row.append(label, target);
    read = () => target.value;
  }

  const report = (message: string | undefined) => {
    invalid = message !== undefined;
    note.textContent = message ?? "";
    if (invalid) {
      target.setAttribute("aria-invalid", "true");
      target.setAttribute("aria-describedby", note.id);
    } else {
      target.removeAttribute("aria-invalid");
      target.removeAttribute("aria-describedby");
    }
  };
  for (const type of saveOn) {
    target.addEventListener(type, (event) => {
      if (type === "keydown" && (event as KeyboardEvent).key !== "Enter") return;
      const raw = read();
      // Tabbing through must not store the default as the user's choice.
      if (!invalid && String(raw) === stored) return;
      void save(raw).then(report);
    });
  }
  target.disabled = true;
  const lock = document.createElement("p");
  row.append(note, lock);

  /** `locked`: the value is set by the organization. */
  const show = (value: unknown, locked = false) => {
    const text = asText(value);
    target.disabled = locked;
    lock.textContent = locked ? t("setByOrganization") : "";
    if (text === stored) return;
    stored = text;
    if (control.type === "switch") {
      (target as HTMLInputElement).checked = value === true;
      target.dispatchEvent(new Event("show"));
    } else target.value = text;
    report(undefined);
  };
  return { row, show };
}
