import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { setSetting } from "../src/core/settings";
import { setEnabled } from "../src/core/state";
import { intervalMinutes, sessionsAutoSave } from "../src/features/sessions-auto-save";
import { autoSave, LIST, sessionKey } from "../src/features/sessions-save";
import { fakeBrowser } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
let url: string;
let title: string;
let incognito: boolean;

beforeEach(() => {
  fake = fakeBrowser();
  url = "https://a.test/";
  title = "A";
  incognito = false;
  Object.assign(fake.browser, {
    windows: {
      getAll: async () => [
        { id: 1, incognito, tabs: [{ index: 0, url, title, pinned: false, active: true }] },
      ],
    },
    tabGroups: { query: async () => [] },
  });
});

const list = async () =>
  ((await browser.storage.local.get(LIST))[LIST] ?? []) as { id: string; auto?: true }[];
const stored = () =>
  Object.keys(fake.browser.storage.local.data).filter((k) => k.startsWith(sessionKey("")));

test("an unchanged session is not saved again, even with a new title", async () => {
  await autoSave(5);
  title = "(1) A";
  await autoSave(5);
  expect(await list()).toHaveLength(1);
  url = "https://b.test/";
  await autoSave(5);
  expect(await list()).toHaveLength(2);
});

test("only the oldest automatic copies are replaced", async () => {
  const manual = { id: "mine", savedAt: 1 };
  await browser.storage.local.set({ [LIST]: [manual], [sessionKey("mine")]: {} });
  for (const next of ["1", "2", "3"]) {
    url = `https://a.test/${next}`;
    await autoSave(2);
  }
  const entries = await list();
  expect(entries[0]).toEqual(manual);
  expect(entries).toHaveLength(3);
  expect(stored().sort()).toEqual(entries.map((e) => sessionKey(e.id)).sort());
});

test("a failed write removes nothing", async () => {
  await autoSave(1);
  const before = stored();
  url = "https://b.test/";
  vi.spyOn(fake.browser.storage.local, "set").mockRejectedValueOnce(new Error("disk full"));
  await expect(autoSave(1)).rejects.toThrow("disk full");
  expect(stored()).toEqual(before);
});

test("private windows and empty tabs are not saved", async () => {
  incognito = true;
  await autoSave(1);
  incognito = false;
  url = "about:newtab";
  await autoSave(1);
  expect(await list()).toEqual([]);
});

test("changing the interval reschedules the alarm", async () => {
  for (const p of ["tabs", "cookies", "tabGroups"]) fake.browser.permissions.granted.add(p);
  await setEnabled("sessions-auto-save", true);
  boot([sessionsAutoSave]);
  const period = async () => (await browser.alarms.get("sessions-auto-save:save"))?.periodInMinutes;
  await vi.waitFor(async () => expect(await period()).toBe(10));
  await setSetting(intervalMinutes, 30);
  await vi.waitFor(async () => expect(await period()).toBe(30));
});
