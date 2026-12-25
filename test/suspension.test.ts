// Simulates a suspended background page: fresh modules and no listeners, same storage.
import { beforeEach, expect, test, vi } from "vitest";
import { fakeBrowser, fakeFeature } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
let calls: string[];
beforeEach(() => {
  fake = fakeBrowser();
  calls = [];
});

/** Loads fresh modules and returns the background script's synchronous part. */
async function load() {
  fake.restart();
  vi.resetModules();
  const { boot } = await import("../src/core/boot");
  const { on } = await import("../src/core/feature");
  const feature = fakeFeature("a", {
    listeners: [
      on(
        () => fake.browser.runtime.onStartup,
        () => {
          calls.push("event");
        },
      ),
    ],
    start: () => {
      calls.push("start");
    },
    stop: () => {
      calls.push("stop");
    },
  });
  return () => boot([feature]);
}

const wake = async () => (await load())();

test("adds listeners synchronously and starts again after every wake-up", async () => {
  await fake.browser.storage.local.set({ "enabled:a": true });
  await (await wake()).settled();
  const start = await load();
  const runtime = start();
  // Core and feature listener: nothing was awaited since the script ran.
  expect(fake.browser.runtime.onStartup.listeners.size).toBe(2);
  await Promise.all(fake.browser.runtime.onStartup.emit());
  await runtime.settled();
  expect(calls).toEqual(["start", "start", "event"]);
});

test("stops a feature that was switched off while the page was suspended", async () => {
  await fake.browser.storage.local.set({ "enabled:a": true });
  await (await wake()).settled();
  fake.restart();
  await fake.browser.storage.local.set({ "enabled:a": false });
  await (await wake()).settled();
  expect(calls).toEqual(["start", "stop"]);
  await (await wake()).settled();
  expect(calls).toEqual(["start", "stop"]);
});
