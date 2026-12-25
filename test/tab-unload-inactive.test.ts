import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { siteRulesSetting } from "../src/core/site-rules";
import { setEnabled } from "../src/core/state";
import {
  idleMinutes,
  tabUnloadInactive,
  unloadInactive,
} from "../src/features/tab-unload-inactive";
import { fakeBrowser } from "./fake-browser";

const MIN = 60_000;
const NOW = Date.now();
const LONG_AGO = NOW - 61 * MIN;
const ALARM = "tab-unload-inactive:check";

type Tab = Record<string, unknown> & { id: number };
const tab = (id: number, extra: Record<string, unknown> = {}): Tab => ({
  id,
  url: `https://site${id}.example/`,
  lastAccessed: LONG_AGO,
  active: false,
  pinned: false,
  audible: false,
  discarded: false,
  status: "complete",
  ...extra,
});

let fake: ReturnType<typeof fakeBrowser>;
let tabs: Tab[];
let discard: ReturnType<typeof vi.fn>;
const find = (id: number) => {
  const found = tabs.find((t) => t.id === id);
  if (!found) throw new Error(`Invalid tab ID: ${id}`);
  return found;
};
const discarded = () => discard.mock.calls.flatMap(([ids]) => ids);
/** Changes the tabs right after the query has answered. */
const afterQuery = (change: () => unknown) =>
  Object.assign(fake.browser.tabs, {
    query: async () => {
      const answer = structuredClone(tabs);
      await change();
      return answer;
    },
  });
afterEach(() => vi.useRealTimers());
beforeEach(() => {
  fake = fakeBrowser();
  tabs = [];
  // Like Firefox 140: one unknown id rejects the whole call, and nothing is discarded.
  discard = vi.fn(async (ids: number | number[]) => {
    for (const id of [ids].flat()) find(id);
  });
  Object.assign(fake.browser.tabs, {
    query: vi.fn(async () => structuredClone(tabs)),
    get: vi.fn(async (id: number) => structuredClone(find(id))),
    discard,
  });
  fake.browser.permissions.granted.add("tabs");
});

test("discards only idle tabs that no protection rule keeps", async () => {
  await fake.browser.storage.local.set({
    [siteRulesSetting("tab-unload-inactive").key]: { "bank.example": "block" },
  });
  await fake.browser.storage.session.set({ "tab-form-guard:dirty": [12] });
  tabs = [
    tab(1),
    tab(2, { lastAccessed: NOW - 60 * MIN }), // exactly at the limit: not yet idle
    tab(3, { lastAccessed: undefined }), // unknown idle time: kept
    tab(4, { active: true }),
    tab(5, { pinned: true }),
    tab(6, { audible: true }),
    tab(7, { status: "loading" }),
    tab(8, { url: "about:blank" }),
    tab(9, { url: "https://bank.example/" }),
    tab(10, { discarded: true }),
    tab(11, { url: undefined }),
    tab(12), // unsaved form input
  ];
  await unloadInactive(NOW);
  expect(discarded()).toEqual([1]);
});

test("does not call tabs.discard when nothing is idle", async () => {
  tabs = [tab(1, { lastAccessed: NOW })];
  await unloadInactive(NOW);
  expect(discard).not.toHaveBeenCalled();
});

test("the idle limit comes from the setting, and an invalid value falls back to the default", async () => {
  tabs = [tab(1, { lastAccessed: NOW - 11 * MIN })];
  await fake.browser.storage.local.set({ [idleMinutes.key]: 10 });
  await unloadInactive(NOW);
  expect(discard).toHaveBeenCalledWith(1);

  discard.mockClear();
  await fake.browser.storage.local.set({ [idleMinutes.key]: 0 }); // invalid: default 60 min
  await unloadInactive(NOW);
  expect(discard).not.toHaveBeenCalled();
});

test("runs from a scheduled alarm and clears it when switched off", async () => {
  tabs = [tab(1)];
  const runtime = boot([tabUnloadInactive]);
  await setEnabled(tabUnloadInactive.id, true);
  await runtime.settled();
  expect(fake.browser.alarms.all.get(ALARM)?.periodInMinutes).toBe(5);

  await Promise.all(fake.browser.alarms.onAlarm.emit({ name: ALARM, scheduledTime: 0 }));
  expect(discard).toHaveBeenCalledWith(1);

  await setEnabled(tabUnloadInactive.id, false);
  await runtime.settled();
  await vi.waitFor(() => expect(fake.browser.alarms.all.has(ALARM)).toBe(false));
});

test("the alarm is created again after a browser restart", async () => {
  await setEnabled(tabUnloadInactive.id, true);
  await boot([tabUnloadInactive]).settled();
  fake.browser.alarms.all.clear(); // Firefox restarted: alarms are gone
  fake.restart();
  await boot([tabUnloadInactive]).settled();
  expect(fake.browser.alarms.all.has(ALARM)).toBe(true);
});

test("keeps private tabs", async () => {
  tabs = [tab(1, { incognito: true }), tab(2)];
  await unloadInactive(NOW);
  expect(discarded()).toEqual([2]);
});

test("a tab that closes after the query does not stop the others", async () => {
  tabs = [tab(1), tab(2), tab(3)];
  afterQuery(() => tabs.splice(1, 1));
  await unloadInactive(NOW);
  expect(discarded()).toEqual([1, 3]);
});

test("keeps a tab that changes after the query", async () => {
  tabs = [tab(1), tab(2), tab(3), tab(4)];
  afterQuery(async () => {
    Object.assign(find(1), { audible: true });
    Object.assign(find(2), { active: true, lastAccessed: NOW });
    await fake.browser.storage.session.set({ "tab-form-guard:dirty": [3] });
  });
  await unloadInactive(NOW);
  expect(discarded()).toEqual([4]);
});

test("time asleep does not count as idle", async () => {
  tabs = [tab(1, { lastAccessed: NOW })];
  await unloadInactive(NOW);
  const wake = NOW + 8 * 60 * MIN;
  for (let minute = 0; minute <= 60; minute += 5) await unloadInactive(wake + minute * MIN);
  expect(discard).not.toHaveBeenCalled();
  await unloadInactive(wake + 65 * MIN);
  expect(discarded()).toEqual([1]);
});

test("sleeping before the first check does not count as idle either", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  tabs = [tab(1, { lastAccessed: NOW })];
  const runtime = boot([tabUnloadInactive]);
  await setEnabled(tabUnloadInactive.id, true);
  await runtime.settled();

  vi.setSystemTime(NOW + 8 * 60 * MIN);
  await Promise.all(fake.browser.alarms.onAlarm.emit({ name: ALARM, scheduledTime: 0 }));
  expect(discard).not.toHaveBeenCalled();
});

test("waking the background page again keeps the same alarm", async () => {
  await setEnabled(tabUnloadInactive.id, true);
  await boot([tabUnloadInactive]).settled();
  const alarm = fake.browser.alarms.all.get(ALARM);
  fake.restart();
  await boot([tabUnloadInactive]).settled();
  expect(fake.browser.alarms.all.get(ALARM)).toBe(alarm);
});

test("stops and leaves nothing behind when the tabs permission is removed", async () => {
  tabs = [tab(1)];
  const runtime = boot([tabUnloadInactive]);
  await setEnabled(tabUnloadInactive.id, true);
  await runtime.settled();

  fake.browser.permissions.revoke("tabs");
  await runtime.settled();
  await vi.waitFor(() => expect(fake.browser.alarms.all.has(ALARM)).toBe(false));
  expect(fake.browser.storage.session.data["tab-unload-inactive:clock"]).toBeUndefined();
  await Promise.all(fake.browser.alarms.onAlarm.emit({ name: ALARM, scheduledTime: 0 }));
  expect(discard).not.toHaveBeenCalled();
});

test("keeps the active tab of every window", async () => {
  tabs = [
    tab(1, { windowId: 1, active: true }),
    tab(2, { windowId: 1 }),
    tab(3, { windowId: 2, active: true }),
    tab(4, { windowId: 2 }),
  ];
  await unloadInactive(NOW);
  expect(discarded()).toEqual([2, 4]);
});

test("keeps a locked tab loaded", async () => {
  await fake.browser.storage.local.set({ "enabled:tab-lock": true });
  Object.assign(fake.browser, { sessions: { getTabValue: async (id: number) => id === 2 } });
  tabs = [tab(1), tab(2)];
  await unloadInactive(NOW);
  expect(discarded()).toEqual([1]);
});
