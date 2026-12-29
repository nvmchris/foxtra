import { expect, test } from "vitest";
import { fakeBrowser, stubBrowser, unknownCalls } from "./fake-browser";

test("an unknown call throws and is recorded, even if the caller swallows it", async () => {
  fakeBrowser();
  expect(() => browser.tabs.discard(1)).toThrow("Unknown API: browser.tabs.discard");
  try {
    await browser.storage.local.clear();
  } catch {}
  stubBrowser({ tabs: {} });
  expect(() => browser.windows.getAll()).toThrow("Unknown API: browser.windows");
  // Taken out again, or `setup.ts` would fail this test.
  expect(unknownCalls.splice(0)).toEqual([
    "browser.tabs.discard",
    "browser.storage.local.clear",
    "browser.windows",
  ]);
});
