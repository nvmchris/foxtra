import { reportError } from "../core/errors";
import type { Feature } from "../core/feature";
import type { PopupAction } from "../popup/actions";
import { type MessageKey, t } from "../shared/i18n";
import { formatList } from "../shared/locale";
import {
  type ProtectionReason,
  protectionState,
  splitByProtection,
} from "../shared/tab-protection";

const ID = "tab-unload-manual";

/** "selected": the highlighted tabs of this window. "others": every tab. */
export type UnloadScope = "selected" | "others";

const LABEL: Record<ProtectionReason, MessageKey> = {
  active: "reasonActive",
  restricted: "reasonRestricted",
  locked: "reasonLocked",
  "unsaved-form": "reasonUnsavedForm",
  unloaded: "reasonUnloaded",
  pinned: "reasonPinned",
  audible: "reasonAudible",
};

/** Unloads what the scope allows. Pinned and playing tabs are always kept. */
export async function unloadTabs(scope: UnloadScope): Promise<string> {
  try {
    const tabs = await browser.tabs.query(
      scope === "selected" ? { highlighted: true, currentWindow: true } : {},
    );
    if (tabs.length === 0) {
      return t(scope === "selected" ? "unloadNoneSelected" : "unloadNoOthers");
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
    return t("unloadFailed");
  }
}

function summary(unloaded: number, keptReasons: ProtectionReason[][]): string {
  const counts = new Map<string, number>();
  for (const reasons of keptReasons) {
    const label = t(LABEL[reasons[0]]);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const detail = formatList([...counts].map(([label, n]) => t("reasonCount", n, label)));
  return detail
    ? t("unloadedKept", unloaded, keptReasons.length, detail)
    : t("unloadedCount", unloaded);
}

export const popupActions: PopupAction[] = [
  {
    id: "unload-selected",
    get label() {
      return t("unloadSelected");
    },
    run: () => unloadTabs("selected"),
  },
  {
    id: "unload-others",
    get label() {
      return t("unloadOthers");
    },
    run: () => unloadTabs("others"),
  },
];

export const tabUnloadManual: Feature = {
  id: ID,
  get name() {
    return t("tabUnloadManualName");
  },
  get description() {
    return t("tabUnloadManualDescription");
  },
  category: "tabs",
  permissions: ["tabs"],
  popup: { actions: popupActions },
  start: () => {},
  stop: () => {},
};
