import { expect, test } from "vitest";
import { send } from "../src/core/messaging";
import { tabDuplicates } from "../src/features/tab-duplicates";
import { fakeWindows } from "./fake-windows";

const url = "https://example.com/a";

test("closing extras never takes pinned tabs, and keeps one of each group", async () => {
  const fake = fakeWindows([
    { id: 1, url },
    { id: 2, url, pinned: true },
    { id: 3, url, windowId: 2 },
  ]);
  fake.browser.runtime.onMessage.addListener(((message: { type: string; data: never }) => {
    const handler = tabDuplicates.messages?.[message.type as "tab-duplicates/close"];
    return Promise.resolve(handler?.(message.data, {})).then((value) => ({ ok: true, value }));
  }) as never);
  // Ids that are not extras, such as the pinned tab, are ignored.
  expect(await send("tab-duplicates/close", { ids: [1, 2, 3] })).toBe(2);
  expect(fake.state.rows.map((tab) => tab.id)).toEqual([2]);
});
