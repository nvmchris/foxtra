import { expect, test } from "vitest";
import { tabGroupsUnload } from "../src/features/tab-groups-unload";
import { fakeBrowser } from "./fake-browser";

test("skips the active tab and tabs with unsaved forms, and counts what was unloaded", async () => {
  const fake = fakeBrowser();
  const tabs = [1, 2, 3, 4].map((id) => ({
    id,
    groupId: id === 4 ? 6 : 5,
    url: "https://a.test/",
    active: id === 1,
    discarded: false,
  }));
  Object.assign(fake.browser.tabs, {
    query: async ({ discarded }: { discarded?: boolean }) =>
      tabs.filter((t) => discarded === undefined || t.discarded === discarded),
    discard: async (ids: number[]) => {
      for (const t of tabs) if (ids.includes(t.id)) t.discarded = true;
    },
  });
  await browser.storage.session.set({ "tab-form-guard:dirty": [2] });
  const unload = tabGroupsUnload.messages?.["tab-groups-unload/unload"];
  await expect(unload?.({ groupId: 5 }, {})).resolves.toBe(
    "Unloaded tabs: 1. Kept as they were: 2.",
  );
  expect(tabs.map((t) => t.discarded)).toEqual([false, false, true, false]);
});
