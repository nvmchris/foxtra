import { getSetting, type Setting, setSetting } from "../core/settings";

/** The last write made from this page. Lost when the page closes, which is fine for one step. */
let last: { setting: Setting<unknown>; before: unknown; after: unknown } | undefined;

export type UndoResult = "undone" | "changed-elsewhere" | "nothing";

/** Writes a setting and records the change, so that undoLastChange can revert it. */
export async function changeSetting<T>(s: Setting<T>, value: T): Promise<void> {
  const before = await getSetting(s);
  await setSetting(s, value);
  last = { setting: s, before, after: value };
}

/** Reverts the recorded change, unless the setting was changed since. Plain values, so JSON compares them. */
export async function undoLastChange(): Promise<UndoResult> {
  const change = last;
  if (!change) return "nothing";
  last = undefined;
  const current = await getSetting(change.setting);
  if (JSON.stringify(current) !== JSON.stringify(change.after)) return "changed-elsewhere";
  await setSetting(change.setting, change.before);
  return "undone";
}
