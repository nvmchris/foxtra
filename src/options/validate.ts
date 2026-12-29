import type { Control } from "../core/feature";
import { t } from "../shared/i18n";

export type Checked = { ok: true; value: unknown } | { ok: false; message: string };

const ok = (value: unknown): Checked => ({ ok: true, value });
const fail = (message: string): Checked => ({ ok: false, message });

const numberNeeded = ({ min, max }: { min?: number; max?: number }) => {
  if (min !== undefined && max !== undefined) return t("enterNumberRange", min, max);
  if (min !== undefined) return t("enterNumberMin", min);
  if (max !== undefined) return t("enterNumberMax", max);
  return t("enterNumber");
};

/** `pattern` must match the whole value. Patterns come from feature metadata, not from users. */
const matches = (pattern: string | undefined, text: string) =>
  pattern === undefined || new RegExp(`^(?:${pattern})$`, "u").test(text);

/** Checks what the user typed before it is stored. Trims text and drops empty list lines. */
export function validateValue(control: Control, raw: unknown): Checked {
  if (control.type === "switch") {
    return typeof raw === "boolean" ? ok(raw) : fail(t("chooseOnOff"));
  }
  if (typeof raw !== "string") return fail(t("enterValue"));
  switch (control.type) {
    case "select":
      return control.options.includes(raw) ? ok(raw) : fail(t("chooseListed"));
    case "number": {
      const n = raw.trim() === "" ? Number.NaN : Number(raw);
      const low = control.min !== undefined && n < control.min;
      const high = control.max !== undefined && n > control.max;
      return Number.isFinite(n) && !low && !high ? ok(n) : fail(numberNeeded(control));
    }
    case "text": {
      const text = raw.trim();
      return matches(control.pattern, text) ? ok(text) : fail(t("badFormat"));
    }
    case "list": {
      const items = raw
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "");
      const seen = new Set<string>();
      for (const item of items) {
        if (seen.has(item)) return fail(t("listedTwice", item));
        if (!matches(control.pattern, item)) return fail(t("itemBadFormat", item));
        seen.add(item);
      }
      return ok(items);
    }
  }
}
