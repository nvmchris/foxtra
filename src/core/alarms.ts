import { on } from "./feature";

/** Use alarms instead of timers: timers die when the background page is suspended. */
const full = (featureId: string, name: string) => `${featureId}:${name}`;

/**
 * Schedules the alarm, replacing one of the same name that was scheduled differently.
 * Repeating the same call keeps the running alarm, so a wake-up does not reset it; to
 * restart it with the same times, `clearAlarm` first. A new `when` alone does not move
 * a periodic alarm.
 *
 * Periodic alarms are safe to schedule on every `start`. Schedule one-shot alarms from
 * an event or message handler: once fired they are gone, so `start` would create them
 * again after every wake-up. The core clears a feature's alarms when it stops.
 */
export async function scheduleAlarm(
  featureId: string,
  name: string,
  when: { when?: number; delayInMinutes?: number; periodInMinutes?: number },
) {
  const alarm = full(featureId, name);
  // Alarms do not say what delay they were created with, so remember it.
  const key = `core.alarm:${alarm}`;
  const request = JSON.stringify([
    when.delayInMinutes,
    when.periodInMinutes,
    // Features often compute this from the clock, which must not reset a periodic alarm.
    when.periodInMinutes === undefined ? when.when : undefined,
  ]);
  const stored = await browser.storage.session.get(key);
  if (stored[key] === request && (await browser.alarms.get(alarm))) return;
  browser.alarms.create(alarm, when);
  await browser.storage.session.set({ [key]: request });
}

export const clearAlarm = (featureId: string, name: string) =>
  browser.alarms.clear(full(featureId, name));

export async function clearAlarms(featureId: string) {
  const alarms = await browser.alarms.getAll();
  const own = alarms.filter((alarm) => alarm.name.startsWith(`${featureId}:`));
  await Promise.all(own.map((alarm) => browser.alarms.clear(alarm.name)));
}

/** Put into a feature's `listeners`, so that the alarm can wake the background page. */
export const onAlarm = (featureId: string, name: string, handler: () => unknown) =>
  on(
    () => browser.alarms.onAlarm,
    (alarm: browser.alarms.Alarm) => {
      if (alarm.name === full(featureId, name)) return handler();
    },
  );
