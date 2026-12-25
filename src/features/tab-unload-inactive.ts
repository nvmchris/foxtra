import { onAlarm, scheduleAlarm } from "../core/alarms";
import type { Feature } from "../core/feature";
import { getSetting, setting } from "../core/settings";
import { isAllowed, siteRulesSetting } from "../core/site-rules";
import { protectionState, splitByProtection } from "../shared/tab-protection";

const ID = "tab-unload-inactive";
const CHECK = "check";
const CHECK_EVERY_MINUTES = 5;
const CLOCK = `${ID}.clock`;
// A gap this long between two checks means that the computer was asleep.
const SLEEP_GAP = 2 * CHECK_EVERY_MINUTES * 60_000;

/** Idle minutes before a tab is discarded. */
export const idleMinutes = setting(
  `${ID}.idleMinutes`,
  60,
  (value) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 1440,
);

/** Notes that Foxtra is running, and returns when the computer last woke up, or 0. */
// shortcut: idle time starts over after sleep, so a limit longer than the computer stays awake never runs out; subtract the gaps instead if that matters.
async function lastWake(now: number): Promise<number> {
  const clock = (await browser.storage.session.get(CLOCK))[CLOCK] as
    | { seen: number; woke: number }
    | undefined;
  const woke = clock && now - clock.seen > SLEEP_GAP ? now : (clock?.woke ?? 0);
  await browser.storage.session.set({ [CLOCK]: { seen: now, woke } });
  return woke;
}

/** Discards the tabs that have been idle longer than the setting and are not protected. */
export async function unloadInactive(now = Date.now()) {
  const idleLimit = (await getSetting(idleMinutes)) * 60_000;
  // A rule "block" excludes the site and its subdomains.
  const rules = await getSetting(siteRulesSetting(ID));
  const woke = await lastWake(now);

  const unloadable = async (tabs: browser.tabs.Tab[]) => {
    const state = await protectionState(tabs);
    // Without lastAccessed the idle time is unknown, so the tab is kept.
    const idle = tabs.filter(
      (tab) =>
        !tab.incognito &&
        tab.lastAccessed !== undefined &&
        now - Math.max(tab.lastAccessed, woke) > idleLimit &&
        tab.status !== "loading" &&
        (tab.url === undefined || isAllowed(tab.url, rules)),
    );
    // The shared guard holds locks only against closing; unloading skips them too.
    return splitByProtection(idle, "unload", "auto", state).allowed.filter(
      (tab) => !state.locked.has(tab.id as number),
    );
  };

  for (const { id } of await unloadable(await browser.tabs.query({}))) {
    // One at a time: Firefox rejects a whole batch if one of its tabs is gone. The tab may
    // also have changed since the query, so look again.
    try {
      const tab = await browser.tabs.get(id as number);
      if ((await unloadable([tab])).length) await browser.tabs.discard(id as number);
    } catch {
      // Closed in the meantime.
    }
  }
}

export const tabUnloadInactive: Feature = {
  id: ID,
  name: "Unload inactive tabs",
  description:
    'Discards tabs you have not used for a while to save memory. Locked and pinned tabs and tabs playing sound are kept. With "Protect unsaved forms" on, tabs where it detects unsaved input are kept too, but it misses some, for example in rich editors and embedded frames. Without it, unsaved input is lost. A discarded tab reloads when you open it.',
  category: "tabs",
  permissions: ["tabs"],
  siteRules: true,
  settings: [
    {
      setting: idleMinutes,
      control: { type: "number", label: "Minutes without use", min: 1, max: 1440 },
    },
  ],
  listeners: [onAlarm(ID, CHECK, () => unloadInactive())],
  // Alarms are lost when the browser restarts, so start schedules them again.
  start: async () => {
    await lastWake(Date.now());
    await scheduleAlarm(ID, CHECK, { periodInMinutes: CHECK_EVERY_MINUTES });
  },
  // The core clears this feature's alarms when it stops.
  stop: () => browser.storage.session.remove(CLOCK),
};
