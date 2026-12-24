import { onFeatureStopped } from "../core/content";
import { send } from "../core/messaging";

const ID = "tab-form-guard";
// Only the fields a user types into or ticks: hidden and button inputs are skipped.
const SKIPPED = new Set(["hidden", "submit", "button", "reset", "image"]);
const FIELDS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** The parts of a form field that are compared; a subset of the DOM types. */
export interface Field {
  tagName: string;
  type?: string;
  value?: string;
  defaultValue?: string;
  textContent?: string | null;
  isContentEditable?: boolean;
  checked?: boolean;
  defaultChecked?: boolean;
  options?: ArrayLike<{ selected: boolean; defaultSelected: boolean; disabled?: boolean }>;
}

const contentOf = (field: Field) =>
  (field.isContentEditable ? field.textContent : field.value) ?? "";

/**
 * Changed compared with what the page loaded with, or with `before`, the content seen
 * before the first edit. The content itself never leaves the page.
 */
export function isEdited(field: Field, before?: string): boolean {
  if (SKIPPED.has(field.type ?? "")) return false;
  if (before !== undefined && contentOf(field) !== before) return true;
  if (field.isContentEditable) return false; // Has no default to compare with.
  if (field.tagName === "SELECT") {
    const options = Array.from(field.options ?? []);
    // Without a `selected` attribute a dropdown shows its first usable option by itself.
    if (field.type === "select-one" && !options.some((o) => o.defaultSelected)) {
      const first = options.findIndex((o) => !o.disabled);
      return options.some((o, i) => o.selected && i !== first);
    }
    return options.some((o) => o.selected !== o.defaultSelected);
  }
  if (field.type === "checkbox" || field.type === "radio") {
    return field.checked !== field.defaultChecked;
  }
  // The browser rewrites what sliders and colour pickers are given, so only `before` counts.
  if (field.type === "range" || field.type === "color") return false;
  return field.value !== field.defaultValue;
}

export const hasUnsavedInput = (
  fields: ArrayLike<Field>,
  before?: { get(field: Field): string | undefined },
) => Array.from(fields).some((field) => isEdited(field, before?.get(field)));

// shortcut: rich editors without contenteditable and frames other than the top one are not checked, upgrade if a feature needs them.
function watch() {
  const before = new WeakMap<Field, string>();
  const remember = (field: Field | null) => {
    if (!field || before.has(field)) return;
    if (field.isContentEditable || field.value !== undefined) before.set(field, contentOf(field));
  };

  // Undefined: what the background knows is unsure, so the next report is always sent.
  let reported: boolean | undefined = false;
  let failures = 0;
  let pending: ReturnType<typeof setTimeout> | undefined;
  const schedule = (delay: number) => {
    clearTimeout(pending);
    pending = setTimeout(report, delay);
  };
  function report() {
    const dirty = hasUnsavedInput(document.querySelectorAll<HTMLInputElement>(FIELDS), before);
    if (dirty === reported) return;
    reported = dirty;
    send("tab-form-guard/dirty", { dirty }).then(
      () => {
        failures = 0;
      },
      () => {
        reported = undefined;
        if (failures < 5) schedule(1000 * 2 ** failures++);
      },
    );
  }

  // Typing fires input; ticking and choosing fire change; reset runs before the values are reset.
  const onEdit = () => schedule(0);
  const onFocus = (event: Event) => remember(event.target as unknown as Field);
  // Firefox restores form values around the load, without any event.
  const settle = () => schedule(1000);
  const onShow = (event: PageTransitionEvent) => {
    // Back from the cache, or changed while loading: the background may have forgotten.
    if (event.persisted || reported) reported = undefined;
    settle();
  };

  const EDITS = ["input", "change", "reset"] as const;
  for (const type of EDITS) document.addEventListener(type, onEdit, true);
  document.addEventListener("focusin", onFocus, true);
  window.addEventListener("pageshow", onShow);
  remember(document.activeElement as unknown as Field | null);
  if (document.readyState === "complete") settle();

  onFeatureStopped(ID, () => {
    for (const type of EDITS) document.removeEventListener(type, onEdit, true);
    document.removeEventListener("focusin", onFocus, true);
    window.removeEventListener("pageshow", onShow);
    clearTimeout(pending);
    failures = 5; // A report still on its way must not start a new retry.
    scope.foxtraFormGuard = false;
  });
}

// A tab can get the script twice: registered for new pages and injected into open ones.
const scope = globalThis as { foxtraFormGuard?: boolean };
if (typeof document !== "undefined" && !scope.foxtraFormGuard) {
  scope.foxtraFormGuard = true;
  watch();
}
