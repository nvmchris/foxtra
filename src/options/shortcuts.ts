import { reportError } from "../core/errors";
import {
  type CommandShortcut,
  findConflicts,
  formatShortcut,
  type KeyEventLike,
  type ShortcutError,
  validateShortcut,
} from "../shared/shortcuts";
import type { Section } from "./sections";

export interface CommandInfo {
  name: string;
  description?: string;
  shortcut?: string;
}

export interface SuggestedKeys {
  default?: string;
  linux?: string;
  mac?: string;
  windows?: string;
}

/** The part of `browser.commands` that the editor uses; tests pass a fake. */
export interface ShortcutApi {
  getAll(): Promise<CommandInfo[]>;
  update(detail: { name: string; shortcut: string }): Promise<void>;
  reset(name: string): Promise<void>;
}

export type ApplyResult = { ok: true } | { ok: false; message: string };

export type Capture =
  | { kind: "leave" }
  | { kind: "cancel" }
  | { kind: "ignore" }
  | { kind: "error"; message: string }
  | { kind: "shortcut"; shortcut: string };

const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta", "OS", "AltGraph"]);
const OS_KEYS = new Map<string, keyof SuggestedKeys>([
  ["mac", "mac"],
  ["win", "windows"],
  ["linux", "linux"],
]);

const ERROR_TEXT: Record<ShortcutError, string> = {
  invalid_format: "That is not a valid shortcut.",
  invalid_key: "That key cannot be used in a shortcut.",
  invalid_modifier: "Use Ctrl, Alt, Command or MacCtrl as the modifier.",
  invalid_combination: "Use at most two modifiers.",
  duplicate_modifier: "Use each modifier only once.",
  modifier_required: "Add Ctrl, Alt or Command, or use a function key (F1 to F19).",
};

/** The manifest's suggested key for this OS (`os` from runtime.getPlatformInfo), else `default`. */
export function pickDefault(suggested: SuggestedKeys | undefined, os: string): string | undefined {
  const key = OS_KEYS.get(os);
  return (key ? suggested?.[key] : undefined) || suggested?.default;
}

/** Turns one key press into what the editor should do with it. */
export function captureKey(e: KeyEventLike, platform: "mac" | "other"): Capture {
  // Tab and Escape must leave the field, so Tab is never captured and Escape only cancels.
  if (e.key === "Tab") return { kind: "leave" };
  if (e.key === "Escape") return { kind: "cancel" };
  if (MODIFIER_KEYS.has(e.key)) return { kind: "ignore" };
  const shortcut = formatShortcut(e, platform);
  if (shortcut === null) {
    return { kind: "error", message: "That key cannot be used in a shortcut here." };
  }
  const check = validateShortcut(shortcut);
  if (!check.ok) return { kind: "error", message: ERROR_TEXT[check.reason] };
  return { kind: "shortcut", shortcut };
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Validates and saves one shortcut. Conflicts inside Foxtra block the save; Firefox is not asked. */
export async function applyShortcut(
  api: ShortcutApi,
  commands: CommandInfo[],
  name: string,
  shortcut: string,
): Promise<ApplyResult> {
  const check = validateShortcut(shortcut);
  if (!check.ok) return { ok: false, message: ERROR_TEXT[check.reason] };
  const current: CommandShortcut[] = commands.map((c) => ({
    name: c.name,
    shortcut: c.shortcut ?? "",
  }));
  const clashes = findConflicts(current, name, shortcut);
  if (clashes.length) {
    const labels = commands
      .filter((c) => clashes.includes(c.name))
      .map((c) => c.description || c.name);
    return { ok: false, message: `Already used by ${labels.join(", ")}. Choose another shortcut.` };
  }
  try {
    await api.update({ name, shortcut });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: `Firefox did not accept this shortcut: ${errorText(error)}` };
  }
}

/** Restores the manifest's shortcut and description for one command. */
export async function restoreShortcut(api: ShortcutApi, name: string): Promise<ApplyResult> {
  try {
    await api.reset(name);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: `Could not restore the default: ${errorText(error)}` };
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  attrs: Record<string, string> = {},
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

/** Keeps focus on the same control after a re-render, by its data-key. */
function focusedKey(): string | undefined {
  const active = document.activeElement;
  return active instanceof HTMLElement ? active.dataset.key : undefined;
}

function renderRow(
  cmd: CommandInfo,
  index: number,
  all: CommandInfo[],
  suggested: SuggestedKeys | undefined,
  os: string,
  api: ShortcutApi,
  reload: (notice: string, focus?: string) => Promise<void>,
): HTMLLIElement {
  const item = el("li");
  item.className = "shortcut";
  const id = `shortcut-${index}`;
  const label = cmd.description || cmd.name;
  const fallback = pickDefault(suggested, os);

  const input = el("input", undefined, {
    id,
    type: "text",
    readonly: "",
    autocomplete: "off",
    "aria-describedby": `${id}-hint ${id}-status`,
    "data-key": `${cmd.name}:input`,
  });
  const preview = el("p", "No new shortcut chosen.");
  const status = el("p", "", { id: `${id}-status`, role: "status" });
  const save = el("button", "Save", { type: "button", "data-key": `${cmd.name}:save` });
  const clear = el("button", "Clear", { type: "button", "data-key": `${cmd.name}:clear` });
  const restore = el("button", "Restore default", {
    type: "button",
    "data-key": `${cmd.name}:restore`,
  });
  save.disabled = true;

  // undefined means nothing chosen yet; "" means the user chose to clear the shortcut.
  let pending: string | undefined;
  const choose = (value: string | undefined, text: string) => {
    pending = value;
    input.value = value ?? "";
    preview.textContent = text;
    save.disabled = value === undefined;
  };

  input.addEventListener("keydown", (event) => {
    const result = captureKey(event, os === "mac" ? "mac" : "other");
    if (result.kind === "leave") return;
    event.preventDefault();
    if (result.kind === "ignore") return;
    if (result.kind === "cancel") {
      choose(undefined, "No new shortcut chosen.");
      status.textContent = "Cancelled. The shortcut was not changed.";
      input.blur();
      return;
    }
    if (result.kind === "error") {
      status.textContent = result.message;
      return;
    }
    choose(result.shortcut, `New shortcut: ${result.shortcut}. Press Save to apply it.`);
    status.textContent = "";
  });

  clear.addEventListener("click", () => {
    choose("", "New shortcut: none. Press Save to remove it.");
    status.textContent = "";
  });

  save.addEventListener("click", async () => {
    if (pending === undefined) return;
    const result = await applyShortcut(api, all, cmd.name, pending);
    if (result.ok) await reload(`Saved the shortcut for ${label}.`, `${cmd.name}:input`);
    else status.textContent = result.message;
  });

  restore.addEventListener("click", async () => {
    const result = await restoreShortcut(api, cmd.name);
    if (result.ok) await reload(`Restored the default shortcut for ${label}.`);
    else status.textContent = result.message;
  });

  const title = el("p", label);
  title.className = "name";
  const current = el("p", `Current: ${cmd.shortcut || "none"}`);
  const defaults = el("p", `Default: ${fallback || "none"}`);
  const hint = el(
    "p",
    "Press the new key combination. Tab moves on, Escape cancels. Use Ctrl, Alt or Command, or an F key.",
    { id: `${id}-hint` },
  );
  const field = el("label", "New shortcut", { for: id });
  const actions = el("div", undefined, { class: "shortcut-actions" });
  actions.append(save, clear, restore);
  item.append(title, current, defaults, field, input, hint, preview, status, actions);
  return item;
}

/** The real `browser.commands`, with the optional `name` of the typings made required. */
const firefoxCommands = (): ShortcutApi => ({
  getAll: async () =>
    (await browser.commands.getAll()).flatMap((c) =>
      c.name ? [{ name: c.name, description: c.description, shortcut: c.shortcut }] : [],
    ),
  update: (detail) => browser.commands.update(detail),
  reset: (name) => browser.commands.reset(name),
});

/** Renders the shortcut editor into `root`. */
export async function initShortcutEditor(root: HTMLElement, api: ShortcutApi = firefoxCommands()) {
  const os = (await browser.runtime.getPlatformInfo()).os;
  const manifestCommands = browser.runtime.getManifest().commands ?? {};

  const render = async (notice: string, focus?: string) => {
    const focusTarget = focus ?? focusedKey();
    const commands = await api.getAll();
    const heading = el("h2", "Keyboard shortcuts");
    const warning = el(
      "p",
      "Firefox does not report clashes with other add-ons or browser shortcuts, and some combinations are reserved by Firefox and never fire. Foxtra only checks clashes between its own commands.",
    );
    warning.className = "warning";
    const live = el("p", notice, { role: "status" });
    const children: HTMLElement[] = [heading, warning, live];
    if (commands.length === 0) {
      children.push(el("p", "Foxtra has no keyboard shortcuts yet."));
    } else {
      const list = el("ul");
      list.append(
        ...commands.map((cmd, index) =>
          renderRow(
            cmd,
            index,
            commands,
            manifestCommands[cmd.name]?.suggested_key,
            os,
            api,
            render,
          ),
        ),
      );
      children.push(list);
    }
    root.replaceChildren(...children);
    if (focusTarget) {
      const target = [...root.querySelectorAll<HTMLElement>("[data-key]")].find(
        (node) => node.dataset.key === focusTarget && !(node as HTMLButtonElement).disabled,
      );
      target?.focus();
    }
  };

  await render("");
}

export const shortcutsSection: Section = (main) => {
  const root = document.createElement("section");
  main.append(root);
  initShortcutEditor(root).catch((error) => {
    root.textContent = "Could not read the keyboard shortcuts.";
    void reportError("core", "options page: shortcuts", error);
  });
};
