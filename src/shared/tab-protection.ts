/** Shared guard: decides whether Foxtra may close or unload a tab, and why not. */

import { readManaged } from "../core/managed";
import { formDirtyTabIds } from "../features/tab-form-guard";

/** Tab value (`browser.sessions`) that marks a locked tab. It survives a session restore. */
export const LOCK_KEY = "tab-lock";

export type ProtectionAction = "close" | "unload";
/** "auto": Foxtra acts on its own rule. "explicit": the user picked this tab. */
export type ProtectionIntent = "auto" | "explicit";
export type ProtectionReason =
  "active" | "restricted" | "locked" | "unsaved-form" | "unloaded" | "pinned" | "audible";

/** "allow": go ahead. "confirm": only after the user agrees. "never": skip it. */
export type Protection =
  { verdict: "allow" } | { verdict: "confirm" | "never"; reasons: ProtectionReason[] };

export interface ProtectionState {
  locked: ReadonlySet<number>;
  unsavedForms: ReadonlySet<number>;
}

export type ProtectionTab = Pick<
  browser.tabs.Tab,
  "id" | "url" | "active" | "pinned" | "audible" | "discarded"
>;

export interface ProtectionSplit<T> {
  allowed: T[];
  confirm: { tab: T; reasons: ProtectionReason[] }[];
  protected: { tab: T; reasons: ProtectionReason[] }[];
}

const SOFT: readonly ProtectionReason[] = ["pinned", "audible"];

function isWebUrl(url: string | undefined): boolean {
  if (url === undefined) return false;
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/** Says whether Foxtra may close or unload this tab, and every reason it may not. */
export function protectionFor(
  tab: ProtectionTab,
  action: ProtectionAction,
  intent: ProtectionIntent,
  state: ProtectionState,
): Protection {
  const id = tab.id;
  const reasons: ProtectionReason[] = [];
  if (tab.active) reasons.push("active");
  if (id === undefined || !isWebUrl(tab.url)) reasons.push("restricted");
  if (id !== undefined && action === "close" && state.locked.has(id)) reasons.push("locked");
  if (id !== undefined && state.unsavedForms.has(id)) reasons.push("unsaved-form");
  if (action === "unload" && tab.discarded) reasons.push("unloaded");
  if (tab.pinned) reasons.push("pinned");
  if (tab.audible) reasons.push("audible");

  if (reasons.length === 0) return { verdict: "allow" };
  const hard = reasons.some((reason) => !SOFT.includes(reason));
  if (hard || intent === "auto") return { verdict: "never", reasons };
  return { verdict: "confirm", reasons };
}

/** Splits tabs into allowed, needs-confirmation and protected, keeping input order. */
export function splitByProtection<T extends ProtectionTab>(
  tabs: readonly T[],
  action: ProtectionAction,
  intent: ProtectionIntent,
  state: ProtectionState,
): ProtectionSplit<T> {
  const result: ProtectionSplit<T> = { allowed: [], confirm: [], protected: [] };
  for (const tab of tabs) {
    const decision = protectionFor(tab, action, intent, state);
    if (decision.verdict === "allow") result.allowed.push(tab);
    else if (decision.verdict === "confirm")
      result.confirm.push({ tab, reasons: decision.reasons });
    else result.protected.push({ tab, reasons: decision.reasons });
  }
  return result;
}

/**
 * The locks and unsaved forms of these tabs. Every action that closes tabs reads it right before
 * closing. Throws if locks are on but cannot be read, so that nothing gets closed then.
 */
export async function protectionState(tabs: readonly { id?: number }[]): Promise<ProtectionState> {
  const locked = new Set<number>();
  const enabled = `enabled:${LOCK_KEY}`;
  const stored = await browser.storage.local.get(enabled);
  // As in readStatus: an organization's value wins.
  if ({ ...stored, ...(await readManaged([enabled])) }[enabled] === true) {
    await Promise.all(
      tabs.map(async ({ id }) => {
        if (id !== undefined && (await browser.sessions.getTabValue(id, LOCK_KEY))) locked.add(id);
      }),
    );
  }
  return { locked, unsavedForms: await formDirtyTabIds() };
}
