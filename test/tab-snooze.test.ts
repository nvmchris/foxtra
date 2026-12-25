import { afterEach, expect, test, vi } from "vitest";
import { snoozed, tabSnooze } from "../src/features/tab-snooze";
import { fakeWindows } from "./fake-windows";

const hour = 3_600_000;
const snooze = (tabId: number) =>
  tabSnooze.messages?.["tab-snooze/snooze"]?.({ tabId, wakeAt: Date.now() + hour }, {});
// start() does not wait; stop() waits for what it queued.
const restart = async () => {
  await tabSnooze.start();
  await tabSnooze.stop();
};

afterEach(() => void vi.useRealTimers());

test("saved before closing; a missed time opens once after a restart", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const fake = fakeWindows([{ id: 1, pinned: true }, { id: 2 }]);
  await snooze(1);
  expect(fake.state.rows.map((tab) => tab.id)).toEqual([2]);
  expect(await snoozed()).toHaveLength(1);
  expect(fake.browser.alarms.all.get("tab-snooze:wake")?.scheduledTime).toBe(Date.now() + hour);

  vi.setSystemTime(Date.now() + 2 * hour);
  fake.browser.alarms.all.clear(); // As after a restart.
  fake.state.failCreate = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
  await restart();
  expect(await snoozed()).toHaveLength(1);
  // Retried later, not at once.
  expect(fake.browser.alarms.all.get("tab-snooze:wake")?.scheduledTime).toBeGreaterThan(Date.now());

  fake.state.failCreate = false;
  await Promise.all([restart(), restart()]);
  expect(fake.state.created.map((tab) => tab.url)).toEqual(["https://example.com/1"]);
  expect(await snoozed()).toEqual([]);
  expect(fake.state.created[0].pinned).toBe(true);
});

test("private, locked and unsaved-form tabs are not closed", async () => {
  const fake = fakeWindows([{ id: 1, incognito: true }, { id: 2 }]);
  await fake.browser.storage.session.set({ "tab-form-guard:dirty": [2] });
  await expect(snooze(1)).rejects.toThrow("Private");
  await expect(snooze(2)).rejects.toThrow("unsaved");
  await fake.browser.storage.local.set({ "enabled:tab-lock": true });
  Object.assign(fake.browser, { sessions: { getTabValue: async (id: number) => id === 2 } });
  await fake.browser.storage.session.set({ "tab-form-guard:dirty": [] });
  await expect(snooze(2)).rejects.toThrow("locked");
  expect(fake.state.rows).toHaveLength(2);
  expect(await snoozed()).toEqual([]);
});
