import { expect, test } from "vitest";
import { matchRules, tabCloseRules } from "../src/features/tab-close-rules";
import { fakeWindows } from "./fake-windows";

const day = 86_400_000;

test("each rule picks its tabs, relative to the active one", () => {
  const { state } = fakeWindows([
    { id: 1, url: "https://a.test/1", lastAccessed: 0 },
    { id: 2, url: "https://a.test/2", active: true, lastAccessed: 10 * day },
    { id: 3, url: "https://b.test/", lastAccessed: 9 * day },
  ]);
  const found = matchRules(state.rows, 7, 10 * day).map((r) => r.tabs.map((tab) => tab.id));
  expect(found).toEqual([[1], [3], [1, 2], [1]]);
});

test("closing spares locked and unsaved-form tabs", async () => {
  const fake = fakeWindows([{ id: 1 }, { id: 2 }, { id: 3 }]);
  await fake.browser.storage.session.set({ "tab-form-guard:dirty": [1] });
  await fake.browser.storage.local.set({ "enabled:tab-lock": true });
  Object.assign(fake.browser, { sessions: { getTabValue: async (id: number) => id === 2 } });
  await tabCloseRules.messages?.["tab-close-rules/close"]?.({ ids: [1, 2, 3] }, {});
  expect(fake.state.rows.map((tab) => tab.id)).toEqual([1, 2]);
});
