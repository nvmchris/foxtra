import { describe, expect, test } from "vitest";
import {
  type CommandShortcut,
  findConflicts,
  formatShortcut,
  type KeyEventLike,
  validateShortcut,
} from "../src/shared/shortcuts";

const press = (over: Partial<KeyEventLike>): KeyEventLike => ({
  key: "",
  code: "",
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...over,
});

describe("formatShortcut", () => {
  test("formats a letter with Ctrl and Shift", () => {
    const e = press({ key: "y", code: "KeyY", ctrlKey: true, shiftKey: true });
    expect(formatShortcut(e, "other")).toBe("Ctrl+Shift+Y");
  });

  test("puts the modifiers in a fixed order", () => {
    const e = press({ key: "a", code: "KeyA", shiftKey: true, altKey: true, ctrlKey: true });
    expect(formatShortcut(e, "other")).toBe("Ctrl+Alt+Shift+A");
  });

  test("uses the shifted key value for symbols and the physical code for digits", () => {
    const e = press({ key: "!", code: "Digit1", shiftKey: true, ctrlKey: true });
    expect(formatShortcut(e, "other")).toBe("Ctrl+Shift+1");
  });

  test("maps named keys", () => {
    expect(formatShortcut(press({ key: " ", code: "Space", ctrlKey: true }), "other")).toBe(
      "Ctrl+Space",
    );
    expect(formatShortcut(press({ key: "ArrowUp", code: "ArrowUp", altKey: true }), "other")).toBe(
      "Alt+Up",
    );
    expect(formatShortcut(press({ key: ",", code: "Comma", ctrlKey: true }), "other")).toBe(
      "Ctrl+Comma",
    );
  });

  test("keeps function keys with or without a modifier", () => {
    expect(formatShortcut(press({ key: "F13", code: "F13" }), "other")).toBe("F13");
    expect(formatShortcut(press({ key: "F5", code: "F5", shiftKey: true }), "other")).toBe(
      "Shift+F5",
    );
  });

  test("returns a media key without modifiers", () => {
    expect(formatShortcut(press({ key: "MediaPlayPause", code: "MediaPlayPause" }), "other")).toBe(
      "MediaPlayPause",
    );
  });

  test("uses Command and MacCtrl on macOS", () => {
    expect(formatShortcut(press({ key: "a", code: "KeyA", ctrlKey: true }), "mac")).toBe(
      "MacCtrl+A",
    );
    expect(formatShortcut(press({ key: "a", code: "KeyA", metaKey: true }), "mac")).toBe(
      "Command+A",
    );
    expect(
      formatShortcut(press({ key: "a", code: "KeyA", ctrlKey: true, metaKey: true }), "mac"),
    ).toBe("MacCtrl+Command+A");
  });

  test("returns null for Meta outside macOS, where Firefox would read Command as Ctrl", () => {
    expect(formatShortcut(press({ key: "a", code: "KeyA", metaKey: true }), "other")).toBeNull();
  });

  test("returns null while only modifiers are pressed", () => {
    for (const key of ["Control", "Shift", "Alt", "Meta", "OS", "AltGraph"]) {
      const e = press({ key, code: `${key}Left`, ctrlKey: true, shiftKey: true });
      expect(formatShortcut(e, "other")).toBeNull();
    }
  });

  test("returns null for keys that cannot be bound", () => {
    expect(formatShortcut(press({ key: "Escape", code: "Escape" }), "other")).toBeNull();
    expect(formatShortcut(press({ key: "Tab", code: "Tab", ctrlKey: true }), "other")).toBeNull();
  });

  test("handles empty and malformed events without throwing", () => {
    expect(formatShortcut(press({}), "other")).toBeNull();
    expect(formatShortcut(press({ key: undefined as unknown as string }), "other")).toBeNull();
  });

  test("does not mutate its input", () => {
    const e = Object.freeze(press({ key: "a", code: "KeyA", ctrlKey: true }));
    expect(formatShortcut(e, "other")).toBe("Ctrl+A");
  });
});

describe("validateShortcut", () => {
  test("accepts the empty string, which clears a shortcut", () => {
    expect(validateShortcut("")).toEqual({ ok: true });
  });

  test("accepts valid combinations", () => {
    for (const s of ["Ctrl+Shift+Y", "Alt+Shift+U", "MacCtrl+Ctrl+A", "Ctrl+Space", "Alt+Up"]) {
      expect(validateShortcut(s)).toEqual({ ok: true });
    }
  });

  test("accepts F13 to F19 for commands.update and Shift with a function key", () => {
    expect(validateShortcut("F13")).toEqual({ ok: true });
    expect(validateShortcut("Ctrl+F19")).toEqual({ ok: true });
    expect(validateShortcut("Shift+F5")).toEqual({ ok: true });
  });

  test("accepts media keys on their own", () => {
    expect(validateShortcut("MediaPlayPause")).toEqual({ ok: true });
    expect(validateShortcut(" MediaStop ")).toEqual({ ok: true });
  });

  test("tolerates spaces around the parts", () => {
    expect(validateShortcut(" Ctrl + Shift + Y ")).toEqual({ ok: true });
  });

  test("rejects Shift as the only modifier on a letter", () => {
    expect(validateShortcut("Shift+A")).toEqual({ ok: false, reason: "modifier_required" });
  });

  test("rejects a key with no modifier unless it is a function key", () => {
    expect(validateShortcut("A")).toEqual({ ok: false, reason: "modifier_required" });
    expect(validateShortcut("F20")).toEqual({ ok: false, reason: "modifier_required" });
  });

  test("rejects three modifiers", () => {
    expect(validateShortcut("Ctrl+Alt+Shift+A")).toEqual({
      ok: false,
      reason: "invalid_combination",
    });
  });

  test("rejects the same modifier twice, including Ctrl with Command", () => {
    expect(validateShortcut("Ctrl+Ctrl+A")).toEqual({ ok: false, reason: "duplicate_modifier" });
    expect(validateShortcut("Ctrl+Command+A")).toEqual({
      ok: false,
      reason: "duplicate_modifier",
    });
  });

  test("rejects unknown modifiers, including prototype names", () => {
    expect(validateShortcut("Foo+A")).toEqual({ ok: false, reason: "invalid_modifier" });
    expect(validateShortcut("constructor+A")).toEqual({ ok: false, reason: "invalid_modifier" });
    expect(validateShortcut("+A")).toEqual({ ok: false, reason: "invalid_modifier" });
  });

  test("rejects keys outside the allowed set", () => {
    expect(validateShortcut("Ctrl+a")).toEqual({ ok: false, reason: "invalid_key" });
    expect(validateShortcut("Ctrl+Escape")).toEqual({ ok: false, reason: "invalid_key" });
    expect(validateShortcut("Ctrl+Foo")).toEqual({ ok: false, reason: "invalid_key" });
    expect(validateShortcut("Ctrl+")).toEqual({ ok: false, reason: "invalid_key" });
    expect(validateShortcut("Ctrl+MediaPlayPause")).toEqual({ ok: false, reason: "invalid_key" });
  });

  test("returns invalid_format for values that are not strings", () => {
    for (const v of [null, undefined, 42, { shortcut: "Ctrl+A" }]) {
      expect(validateShortcut(v)).toEqual({ ok: false, reason: "invalid_format" });
    }
  });
});

describe("findConflicts", () => {
  const commands: CommandShortcut[] = [
    { name: "open", shortcut: "Shift+Ctrl+Y" },
    { name: "close", shortcut: "Alt+Shift+U" },
    { name: "mute", shortcut: "" },
  ];

  test("finds another command with the same shortcut regardless of modifier order", () => {
    expect(findConflicts(commands, "new", "Ctrl+Shift+Y")).toEqual(["open"]);
  });

  test("treats Ctrl and Command as the same modifier, as Firefox does", () => {
    expect(findConflicts([{ name: "a", shortcut: "Ctrl+Y" }], "b", "Command+Y")).toEqual(["a"]);
  });

  test("does not report the command being edited", () => {
    expect(findConflicts(commands, "open", "Ctrl+Shift+Y")).toEqual([]);
  });

  test("finds nothing for an empty, invalid or unbound proposal", () => {
    expect(findConflicts(commands, "new", "")).toEqual([]);
    expect(findConflicts(commands, "new", "Ctrl+a")).toEqual([]);
    expect(findConflicts(commands, "new", "Shift+A")).toEqual([]);
  });

  test("ignores stored shortcuts that are invalid or empty", () => {
    const stored: CommandShortcut[] = [
      { name: "a", shortcut: "Ctrl+Ctrl+Y" },
      { name: "b", shortcut: "" },
      { name: "c", shortcut: "not a shortcut" },
    ];
    expect(findConflicts(stored, "new", "Ctrl+Y")).toEqual([]);
  });

  test("keeps Alt and MacCtrl distinct", () => {
    expect(findConflicts([{ name: "a", shortcut: "MacCtrl+A" }], "b", "Alt+A")).toEqual([]);
  });

  test("returns every conflicting command and does not mutate the input", () => {
    const input = Object.freeze([
      Object.freeze({ name: "a", shortcut: "Ctrl+Alt+A" }),
      Object.freeze({ name: "b", shortcut: "Alt+Ctrl+A" }),
    ]) as readonly CommandShortcut[];
    expect(findConflicts(input, "c", "Ctrl+Alt+A")).toEqual(["a", "b"]);
    expect(input).toEqual([
      { name: "a", shortcut: "Ctrl+Alt+A" },
      { name: "b", shortcut: "Alt+Ctrl+A" },
    ]);
  });
});
