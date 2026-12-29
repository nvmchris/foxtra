import type { Feature } from "../core/feature";
import type { PopupAction } from "../popup/actions";
import { t } from "../shared/i18n";
import { LOCK_KEY } from "../shared/tab-protection";

async function activeTab(): Promise<number> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) throw new Error(t("noActiveTab"));
  return tab.id;
}

const action = (lock: boolean): PopupAction => ({
  id: lock ? "lock" : "unlock",
  get label() {
    return t(lock ? "lockThis" : "unlockThis");
  },
  available: async () => {
    const locked = Boolean(await browser.sessions.getTabValue(await activeTab(), LOCK_KEY));
    if (locked !== lock) return { ok: true };
    return { ok: false, reason: t(lock ? "alreadyLocked" : "notLocked") };
  },
  run: async () => {
    const tabId = await activeTab();
    if (lock) await browser.sessions.setTabValue(tabId, LOCK_KEY, true);
    else await browser.sessions.removeTabValue(tabId, LOCK_KEY);
    return t(lock ? "tabLocked" : "tabUnlocked");
  },
});

export const tabLock: Feature = {
  id: LOCK_KEY,
  get name() {
    return t("tabLockName");
  },
  get description() {
    return t("tabLockDescription");
  },
  category: "tabs",
  permissions: ["sessions"],
  popup: { actions: [action(true), action(false)] },
  start: () => {},
  // The locks stay on their tabs, for when the feature is switched on again.
  stop: () => {},
};
