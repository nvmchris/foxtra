import { beforeEach, expect, test } from "vitest";
import { tabLock } from "../src/features/tab-lock";
import { protectionState } from "../src/shared/tab-protection";
import { fakeBrowser } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
const values = new Map<number, unknown>();

beforeEach(() => {
  fake = fakeBrowser();
  values.clear();
  Object.assign(fake.browser, {
    sessions: {
      getTabValue: async (id: number) => values.get(id),
      setTabValue: async (id: number, _key: string, value: unknown) => void values.set(id, value),
      removeTabValue: async (id: number) => void values.delete(id),
    },
  });
});

const [lock, unlock] = tabLock.popup?.actions ?? [];

test("lock and unlock the active tab; the guard sees locks and dirty forms", async () => {
  await fake.browser.storage.local.set({ "enabled:tab-lock": true });
  await fake.browser.storage.session.set({ "tab-form-guard:dirty": [2] });
  await lock.run();
  expect(await lock.available?.()).toMatchObject({ ok: false });
  expect(await protectionState([{ id: 1 }, { id: 2 }])).toEqual({
    locked: new Set([1]),
    unsavedForms: new Set([2]),
  });
  await unlock.run();
  expect((await protectionState([{ id: 1 }])).locked.size).toBe(0);
});

test("a restored tab has a new id and is still locked", async () => {
  await fake.browser.storage.local.set({ "enabled:tab-lock": true });
  values.set(77, true); // What session restore does with a tab value.
  expect((await protectionState([{ id: 77 }])).locked).toEqual(new Set([77]));
});

test("locks count only while the feature is on, and unreadable locks fail closed", async () => {
  values.set(1, true);
  expect((await protectionState([{ id: 1 }])).locked.size).toBe(0);
  await fake.browser.storage.local.set({ "enabled:tab-lock": true });
  Object.assign(fake.browser, { sessions: undefined });
  await expect(protectionState([{ id: 1 }])).rejects.toThrow();
});
