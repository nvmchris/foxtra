import { beforeEach, expect, test, vi } from "vitest";
import { onAlarm, scheduleAlarm } from "../src/core/alarms";
import { boot } from "../src/core/boot";
import { setEnabled } from "../src/core/state";
import { fakeBrowser, fakeFeature } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
beforeEach(() => {
  fake = fakeBrowser();
});

test("schedules named alarms, delivers them and clears them on stop", async () => {
  const tick = vi.fn();
  const runtime = boot([
    fakeFeature("a", {
      listeners: [onAlarm("a", "tick", tick)],
      start: () => scheduleAlarm("a", "tick", { periodInMinutes: 5 }),
    }),
  ]);
  await setEnabled("a", true);
  await vi.waitFor(() => expect([...fake.browser.alarms.all.keys()]).toEqual(["a:tick"]));
  await scheduleAlarm("a-b", "tick", { delayInMinutes: 1 });

  for (const name of ["a:tick", "a:other", "a-b:tick"]) {
    await Promise.all(fake.browser.alarms.onAlarm.emit({ name, scheduledTime: 0 }));
  }
  expect(tick).toHaveBeenCalledOnce();

  await setEnabled("a", false);
  await vi.waitFor(() => expect([...fake.browser.alarms.all.keys()]).toEqual(["a-b:tick"]));
  await runtime.settled();
});

test("does not restart the timer of an alarm that is already scheduled", async () => {
  const { create } = fake.browser.alarms;
  await scheduleAlarm("a", "p", { periodInMinutes: 5 });
  await scheduleAlarm("a", "p", { periodInMinutes: 5 });
  await scheduleAlarm("a", "d", { delayInMinutes: 5 });
  await scheduleAlarm("a", "d", { delayInMinutes: 5 });
  expect(create).toHaveBeenCalledTimes(2);
  await scheduleAlarm("a", "p", { periodInMinutes: 10 });
  await scheduleAlarm("a", "d", { when: 123 });
  expect(create).toHaveBeenCalledTimes(4);
});

test("start creates alarms again after a browser restart lost them", async () => {
  const feature = fakeFeature("a", {
    start: () => scheduleAlarm("a", "tick", { periodInMinutes: 5 }),
  });
  await setEnabled("a", true);
  await boot([feature]).settled();
  fake.restart(); // The page only slept: the alarm stays untouched.
  await boot([feature]).settled();
  expect(fake.browser.alarms.create).toHaveBeenCalledOnce();

  fake.restart();
  fake.browser.alarms.all.clear(); // Firefox restarted: alarms and session data are gone.
  await fake.browser.storage.session.remove("core.running");
  await boot([feature]).settled();
  expect(fake.browser.alarms.create).toHaveBeenCalledTimes(2);
});

test("scheduling again with other times takes effect", async () => {
  const { create, all } = fake.browser.alarms;
  await scheduleAlarm("a", "once", { delayInMinutes: 30 });
  await scheduleAlarm("a", "once", { delayInMinutes: 1 });
  expect(create).toHaveBeenLastCalledWith("a:once", { delayInMinutes: 1 });
  await scheduleAlarm("a", "rep", { delayInMinutes: 10, periodInMinutes: 5 });
  await scheduleAlarm("a", "rep", { delayInMinutes: 1, periodInMinutes: 5 });
  expect(create).toHaveBeenCalledTimes(4);

  // A wake-up repeats the same call, also with a `when` computed from the clock.
  await scheduleAlarm("a", "once", { delayInMinutes: 1 });
  await scheduleAlarm("a", "rep", { delayInMinutes: 1, periodInMinutes: 5 });
  await scheduleAlarm("a", "daily", { when: 1000, periodInMinutes: 1440 });
  await scheduleAlarm("a", "daily", { when: 2000, periodInMinutes: 1440 });
  expect(create).toHaveBeenCalledTimes(5);
  expect(all.size).toBe(3);
});
