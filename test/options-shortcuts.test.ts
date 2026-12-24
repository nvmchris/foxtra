import { describe, expect, test } from "vitest";
import {
  applyShortcut,
  type CommandInfo,
  captureKey,
  pickDefault,
  restoreShortcut,
  type ShortcutApi,
} from "../src/options/shortcuts";
import type { KeyEventLike } from "../src/shared/shortcuts";

const press = (over: Partial<KeyEventLike>): KeyEventLike => ({
  key: "",
  code: "",
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...over,
});

function fakeApi(commands: CommandInfo[], failWith?: string) {
  const calls: unknown[][] = [];
  const api: ShortcutApi = {
    getAll: async () => commands,
    update: async (detail) => {
      calls.push(["update", detail]);
      if (failWith) throw new Error(failWith);
    },
    reset: async (name) => {
      calls.push(["reset", name]);
    },
  };
  return { api, calls };
}

describe("pickDefault", () => {
  const suggested = { default: "Ctrl+Y", mac: "Command+Y", windows: "Ctrl+Shift+Y" };

  test("picks the key for the OS", () => {
    expect(pickDefault(suggested, "mac")).toBe("Command+Y");
    expect(pickDefault(suggested, "win")).toBe("Ctrl+Shift+Y");
  });

  test("falls back to default when there is no key for the OS", () => {
    expect(pickDefault(suggested, "linux")).toBe("Ctrl+Y");
    expect(pickDefault(suggested, "android")).toBe("Ctrl+Y");
  });

  test("returns undefined when the command has no suggested key", () => {
    expect(pickDefault(undefined, "mac")).toBeUndefined();
    expect(pickDefault({}, "win")).toBeUndefined();
  });
});

describe("captureKey", () => {
  test("lets Tab leave the field, even with a modifier", () => {
    expect(captureKey(press({ key: "Tab", code: "Tab" }), "other")).toEqual({ kind: "leave" });
    expect(captureKey(press({ key: "Tab", code: "Tab", ctrlKey: true }), "other")).toEqual({
      kind: "leave",
    });
  });

  test("makes Escape cancel", () => {
    expect(captureKey(press({ key: "Escape", code: "Escape" }), "other")).toEqual({
      kind: "cancel",
    });
  });

  test("ignores a modifier pressed on its own", () => {
    expect(
      captureKey(press({ key: "Control", code: "ControlLeft", ctrlKey: true }), "other"),
    ).toEqual({ kind: "ignore" });
  });

  test("returns the formatted shortcut for a valid press", () => {
    expect(captureKey(press({ key: "a", code: "KeyA", ctrlKey: true }), "other")).toEqual({
      kind: "shortcut",
      shortcut: "Ctrl+A",
    });
    expect(captureKey(press({ key: "F13", code: "F13" }), "other")).toEqual({
      kind: "shortcut",
      shortcut: "F13",
    });
  });

  test("explains an invalid press instead of saving it", () => {
    const shiftOnly = captureKey(press({ key: "a", code: "KeyA", shiftKey: true }), "other");
    expect(shiftOnly.kind).toBe("error");
    const meta = captureKey(press({ key: "a", code: "KeyA", metaKey: true }), "other");
    expect(meta.kind).toBe("error");
  });
});

describe("applyShortcut", () => {
  const commands: CommandInfo[] = [
    { name: "open", description: "Open panel", shortcut: "Ctrl+Shift+Y" },
    { name: "close", description: "Close panel", shortcut: "" },
  ];

  test("saves a valid shortcut with commands.update", async () => {
    const { api, calls } = fakeApi(commands);
    expect(await applyShortcut(api, commands, "close", "Alt+Shift+U")).toEqual({ ok: true });
    expect(calls).toEqual([["update", { name: "close", shortcut: "Alt+Shift+U" }]]);
  });

  test("clears a shortcut with the empty string", async () => {
    const { api, calls } = fakeApi(commands);
    expect(await applyShortcut(api, commands, "open", "")).toEqual({ ok: true });
    expect(calls).toEqual([["update", { name: "open", shortcut: "" }]]);
  });

  test("rejects an invalid shortcut without calling Firefox", async () => {
    const { api, calls } = fakeApi(commands);
    const result = await applyShortcut(api, commands, "close", "Shift+A");
    expect(result.ok).toBe(false);
    expect(calls).toEqual([]);
  });

  test("blocks a shortcut used by another Foxtra command and names it", async () => {
    const { api, calls } = fakeApi(commands);
    const result = await applyShortcut(api, commands, "close", "Ctrl+Shift+Y");
    expect(result).toEqual({
      ok: false,
      message: "Already used by Open panel. Choose another shortcut.",
    });
    expect(calls).toEqual([]);
  });

  test("reports the error when Firefox rejects the update", async () => {
    const { api } = fakeApi(commands, "Invalid shortcut");
    expect(await applyShortcut(api, commands, "close", "Ctrl+Alt+U")).toEqual({
      ok: false,
      message: "Firefox did not accept this shortcut: Invalid shortcut",
    });
  });
});

describe("restoreShortcut", () => {
  test("calls reset with the name of the command", async () => {
    const { api, calls } = fakeApi([]);
    expect(await restoreShortcut(api, "open")).toEqual({ ok: true });
    expect(calls).toEqual([["reset", "open"]]);
  });

  test("reports the error when reset fails", async () => {
    const api: ShortcutApi = {
      getAll: async () => [],
      update: async () => {},
      reset: async () => {
        throw new Error("no such command");
      },
    };
    expect(await restoreShortcut(api, "missing")).toEqual({
      ok: false,
      message: "Could not restore the default: no such command",
    });
  });
});
