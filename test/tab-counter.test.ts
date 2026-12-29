import { expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { features } from "../src/core/features";
import { send } from "../src/core/messaging";
import { setSetting } from "../src/core/settings";
import { setEnabled } from "../src/core/state";
import { tabCounter, webOnly } from "../src/examples/tab-counter";
import { FakeEvent, fakeBrowser } from "./fake-browser";

test("counts tabs while it is on", async () => {
  const { browser } = fakeBrowser();
  // Add what the shared fake does not have.
  const onRemoved = new FakeEvent<[number]>();
  const setBadgeText = vi.fn(async (_badge: { text: string }) => {});
  Object.assign(browser, { action: { setBadgeText, setBadgeBackgroundColor: vi.fn() } });
  const rows = [
    { id: 1, url: "https://example.com/" },
    { id: 2, url: "about:blank" },
  ];
  Object.assign(browser.tabs, { onRemoved, rows });
  browser.permissions.granted.add("tabs");
  const badge = () => setBadgeText.mock.lastCall?.[0].text;

  const running = boot([tabCounter]);
  await setEnabled(tabCounter.id, true);
  await running.settled();
  expect(badge()).toBe("2");
  expect(await send("tab-counter/count", null)).toBe(2);

  await setSetting(webOnly, true);
  await vi.waitFor(() => expect(badge()).toBe("1"));

  await Promise.all(onRemoved.emit(1));
  expect(badge()).toBe("0");

  await setEnabled(tabCounter.id, false);
  await running.settled();
  expect(badge()).toBe("");
});

test("the example is not shipped", () => {
  expect(features.map(({ id }) => id)).not.toContain(tabCounter.id);
});
