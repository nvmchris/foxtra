import { reportError } from "../core/errors";
import type { Feature } from "../core/feature";
import type { PopupAction } from "../popup/actions";
import {
  type ProtectionReason,
  protectionState,
  splitByProtection,
} from "../shared/tab-protection";

const ID = "tab-unload-manual";

/** "selected": the highlighted tabs of this window. "others": every tab. */
export type UnloadScope = "selected" | "others";

const LABEL: Record<ProtectionReason, string> = {
  active: "active",
  restricted: "not a web page",
  locked: "locked",
  "unsaved-form": "unsaved form",
  unloaded: "already unloaded",
  pinned: "pinned",
  audible: "playing sound",
};

/** Unloads what the scope allows. Pinned and playing tabs are always kept. */
export async function unloadTabs(scope: UnloadScope): Promise<string> {
  try {
    const tabs = await browser.tabs.query(
      scope === "selected" ? { highlighted: true, currentWindow: true } : {},
    );
    if (tabs.length === 0) {
      return scope === "selected" ? "No tabs selected." : "No other tabs to unload.";
    }
    const state = await protectionState(tabs);
    const plan = splitByProtection(tabs, "unload", "auto", state);
    // The shared guard holds locks only against closing; unloading skips them too.
    const allowed = plan.allowed.flatMap((tab) => (tab.id === undefined ? [] : [tab.id]));
    const ids = allowed.filter((id) => !state.locked.has(id));
    const locked: ProtectionReason[][] = allowed
      .filter((id) => state.locked.has(id))
      .map(() => ["locked"]);
    if (ids.length > 0) await browser.tabs.discard(ids);
    return summary(ids.length, [...plan.protected.map((kept) => kept.reasons), ...locked]);
  } catch (error) {
    await reportError(ID, "unload tabs", error);
    return "Unloading failed. See the error log.";
  }
}

function summary(unloaded: number, keptReasons: ProtectionReason[][]): string {
  const counts = new Map<string, number>();
  for (const reasons of keptReasons) {
    const label = LABEL[reasons[0]];
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const detail = [...counts].map(([label, n]) => `${n} ${label}`).join(", ");
  return detail
    ? `Unloaded ${unloaded}, kept ${keptReasons.length} (${detail})`
    : `Unloaded ${unloaded}`;
}

export const popupActions: PopupAction[] = [
  { id: "unload-selected", label: "Unload selected tabs", run: () => unloadTabs("selected") },
  { id: "unload-others", label: "Unload all other tabs", run: () => unloadTabs("others") },
];

export const tabUnloadManual: Feature = {
  id: ID,
  name: "Unload tabs manually",
  description:
    "Unload one or more selected tabs, or all other tabs, from the toolbar popup. The active tab, locked and pinned tabs, playing tabs and tabs with unsaved forms are kept.",
  category: "tabs",
  permissions: ["tabs"],
  popup: { actions: popupActions },
  start: () => {},
  stop: () => {},
};
