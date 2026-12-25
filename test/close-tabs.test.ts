import { expect, test } from "vitest";
import { closedTabs, closeTabs, reopenTabs } from "../src/shared/close-tabs";
import { fakeWindows } from "./fake-windows";

const KEY = "test.closed";

test("protected and private tabs stay; closed ones are recorded and can be reopened", async () => {
  const fake = fakeWindows([
    { id: 1 },
    { id: 2, pinned: true },
    { id: 3, active: true },
    { id: 4 }, // unsaved form
    { id: 5 }, // locked
    { id: 6, incognito: true },
    { id: 7, cookieStoreId: "firefox-container-1" },
  ]);
  await fake.browser.storage.session.set({ "tab-form-guard:dirty": [4] });
  await fake.browser.storage.local.set({ "enabled:tab-lock": true });
  Object.assign(fake.browser, { sessions: { getTabValue: async (id: number) => id === 5 } });

  expect(await closeTabs(KEY, [1, 2, 3, 4, 5, 6, 7])).toBe(2);
  expect(fake.state.rows.map((tab) => tab.id)).toEqual([2, 3, 4, 5, 6]);

  fake.state.failCreate = true;
  expect(await reopenTabs(KEY)).toBe(0);
  expect(await closedTabs(KEY)).toHaveLength(2);

  fake.state.failCreate = false;
  expect(await reopenTabs(KEY)).toBe(2);
  expect(fake.state.created[1]).toMatchObject({
    url: "https://example.com/7",
    cookieStoreId: "firefox-container-1",
    index: 6,
    discarded: true,
  });
  expect(await closedTabs(KEY)).toEqual([]);
});
