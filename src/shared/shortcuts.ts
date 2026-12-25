export type Platform = "mac" | "other";

export interface KeyEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

export interface CommandShortcut {
  name: string;
  shortcut: string;
}

export type ShortcutError =
  | "invalid_format"
  | "invalid_key"
  | "invalid_modifier"
  | "invalid_combination"
  | "duplicate_modifier"
  | "modifier_required";

export type ShortcutCheck = { ok: true } | { ok: false; reason: ShortcutError };

// Same names and rules as Firefox's ShortcutUtils.validate, with F13-F19 allowed for commands.update.
const MEDIA_KEY = /^(MediaNextTrack|MediaPlayPause|MediaPrevTrack|MediaStop)$/;
const BASIC_KEY =
  /^([A-Z0-9]|Comma|Period|Home|End|PageUp|PageDown|Space|Insert|Delete|Up|Down|Left|Right)$/;
const FUNCTION_KEY = /^(F[1-9]|F1[0-9])$/;
const MODIFIER_TO_FIREFOX = new Map([
  ["Alt", "alt"],
  ["Command", "accel"],
  ["Ctrl", "accel"],
  ["MacCtrl", "control"],
  ["Shift", "shift"],
]);
const NAMED_CODE_TO_KEY = new Map([
  ["Comma", "Comma"],
  ["Period", "Period"],
  ["Home", "Home"],
  ["End", "End"],
  ["PageUp", "PageUp"],
  ["PageDown", "PageDown"],
  ["Space", "Space"],
  ["Insert", "Insert"],
  ["Delete", "Delete"],
  ["ArrowUp", "Up"],
  ["ArrowDown", "Down"],
  ["ArrowLeft", "Left"],
  ["ArrowRight", "Right"],
  ["MediaNextTrack", "MediaNextTrack"],
  ["MediaPlayPause", "MediaPlayPause"],
  ["MediaPrevTrack", "MediaPrevTrack"],
  ["MediaStop", "MediaStop"],
]);

function keyToken(e: KeyEventLike): string | null {
  if (/^[A-Za-z0-9]$/.test(e.key)) return e.key.toUpperCase();
  if (/^F([1-9]|1[0-9])$/.test(e.key)) return e.key;
  const letter = /^(?:Key|Digit)([A-Z0-9])$/.exec(e.code);
  if (letter) return letter[1];
  return NAMED_CODE_TO_KEY.get(e.code) ?? null;
}

/** Turns a key press into a Firefox shortcut string, or null if it is not bindable yet. */
export function formatShortcut(e: KeyEventLike, platform: Platform): string | null {
  const key = keyToken(e);
  // shortcut: Meta outside macOS would be read by Firefox as Ctrl, so it is refused, not guessed.
  if (!key || (platform !== "mac" && e.metaKey)) return null;
  const mods: string[] = [];
  if (e.ctrlKey) mods.push(platform === "mac" ? "MacCtrl" : "Ctrl");
  if (e.metaKey) mods.push("Command");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  return [...mods, key].join("+");
}

/** Checks a shortcut string the way Firefox's commands.update does. The empty string clears it. */
export function validateShortcut(shortcut: unknown): ShortcutCheck {
  if (shortcut === "") return { ok: true };
  if (typeof shortcut !== "string") return { ok: false, reason: "invalid_format" };
  if (MEDIA_KEY.test(shortcut.trim())) return { ok: true };

  const parts = shortcut.split("+").map((part) => part.trim());
  const key = parts.pop() ?? "";
  const mods: string[] = [];
  for (const part of parts) {
    const mod = MODIFIER_TO_FIREFOX.get(part);
    if (!mod) return { ok: false, reason: "invalid_modifier" };
    mods.push(mod);
  }

  switch (mods.length) {
    case 0:
      if (!FUNCTION_KEY.test(key)) return { ok: false, reason: "modifier_required" };
      break;
    case 1:
      if (mods[0] === "shift" && !FUNCTION_KEY.test(key)) {
        return { ok: false, reason: "modifier_required" };
      }
      break;
    case 2:
      if (mods[0] === mods[1]) return { ok: false, reason: "duplicate_modifier" };
      break;
    default:
      return { ok: false, reason: "invalid_combination" };
  }

  if (!BASIC_KEY.test(key) && !FUNCTION_KEY.test(key)) return { ok: false, reason: "invalid_key" };
  return { ok: true };
}

/** Order-independent form of a valid shortcut, or null when it is empty or invalid. */
function canonical(shortcut: unknown): string | null {
  if (typeof shortcut !== "string" || shortcut === "" || !validateShortcut(shortcut).ok) {
    return null;
  }
  if (MEDIA_KEY.test(shortcut.trim())) return shortcut.trim();
  const parts = shortcut.split("+").map((part) => part.trim());
  const key = parts.pop() ?? "";
  const mods = parts.map((part) => MODIFIER_TO_FIREFOX.get(part) ?? "").sort();
  return [...mods, key].join("+");
}

/** Names of the other commands whose shortcut is the same key combination as the proposed one. */
export function findConflicts(
  commands: readonly CommandShortcut[],
  name: string,
  shortcut: string,
): string[] {
  const target = canonical(shortcut);
  if (target === null) return [];
  return commands
    .filter((command) => command.name !== name && canonical(command.shortcut) === target)
    .map((command) => command.name);
}
