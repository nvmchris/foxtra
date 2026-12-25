import type { Feature } from "../core/feature";
import type { PopupAction } from "../popup/actions";
import { LOCK_KEY } from "../shared/tab-protection";

async function activeTab(): Promise<number> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) throw new Error("No active tab");
  return tab.id;
}

const action = (lock: boolean): PopupAction => ({
  id: lock ? "lock" : "unlock",
  label: lock ? "Lock this tab" : "Unlock this tab",
  available: async () => {
    const locked = Boolean(await browser.sessions.getTabValue(await activeTab(), LOCK_KEY));
    if (locked !== lock) return { ok: true };
    return { ok: false, reason: lock ? "This tab is locked." : "This tab is not locked." };
  },
  run: async () => {
    const tabId = await activeTab();
    if (lock) await browser.sessions.setTabValue(tabId, LOCK_KEY, true);
    else await browser.sessions.removeTabValue(tabId, LOCK_KEY);
    return lock ? "Tab locked." : "Tab unlocked.";
  },
});

export const tabLock: Feature = {
  id: LOCK_KEY,
  name: "Lock tabs",
  description:
    "Lock a tab from the toolbar popup, and Foxtra will not close it. Firefox itself still can. A lock is kept when the session is restored.",
  category: "tabs",
  permissions: ["sessions"],
  popup: { actions: [action(true), action(false)] },
  start: () => {},
  // The locks stay on their tabs, for when the feature is switched on again.
  stop: () => {},
};
