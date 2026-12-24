import type { Control } from "../core/feature";

export type Checked = { ok: true; value: unknown } | { ok: false; message: string };

const ok = (value: unknown): Checked => ({ ok: true, value });
const fail = (message: string): Checked => ({ ok: false, message });

const bounds = ({ min, max }: { min?: number; max?: number }) => {
  if (min !== undefined && max !== undefined) return ` from ${min} to ${max}`;
  if (min !== undefined) return ` of at least ${min}`;
  if (max !== undefined) return ` of at most ${max}`;
  return "";
};

/** `pattern` must match the whole value. Patterns come from feature metadata, not from users. */
const matches = (pattern: string | undefined, text: string) =>
  pattern === undefined || new RegExp(`^(?:${pattern})$`, "u").test(text);

/** Checks what the user typed before it is stored. Trims text and drops empty list lines. */
export function validateValue(control: Control, raw: unknown): Checked {
  if (control.type === "switch") {
    return typeof raw === "boolean" ? ok(raw) : fail("Choose on or off.");
  }
  if (typeof raw !== "string") return fail("Enter a value.");
  switch (control.type) {
    case "select":
      return control.options.includes(raw) ? ok(raw) : fail("Choose one of the listed options.");
    case "number": {
      const n = raw.trim() === "" ? Number.NaN : Number(raw);
      const low = control.min !== undefined && n < control.min;
      const high = control.max !== undefined && n > control.max;
      return Number.isFinite(n) && !low && !high
        ? ok(n)
        : fail(`Enter a number${bounds(control)}.`);
    }
    case "text": {
      const text = raw.trim();
      return matches(control.pattern, text)
        ? ok(text)
        : fail("Does not match the expected format.");
    }
    case "list": {
      const items = raw
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "");
      const seen = new Set<string>();
      for (const item of items) {
        if (seen.has(item)) return fail(`"${item}" is listed more than once.`);
        if (!matches(control.pattern, item))
          return fail(`"${item}" does not match the expected format.`);
        seen.add(item);
      }
      return ok(items);
    }
  }
}
