import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { readSafeMode, setEnabled, setSafeMode } from "../src/core/state";
import { fakeBrowser, fakeFeature } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
beforeEach(() => {
  fake = fakeBrowser();
});

test("starts with everything off and restores the previous selection", async () => {
  const start = vi.fn();
  const stop = vi.fn();
  await setEnabled("a", true);
  await setEnabled("b", false);
  await setSafeMode(true);
  const runtime = boot([fakeFeature("a", { start, stop }), fakeFeature("b")]);
  await runtime.settled();
  expect(start).not.toHaveBeenCalled();
  expect(await readSafeMode()).toBe(true);

  await setSafeMode(false);
  await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
  expect(fake.browser.storage.local.data).toMatchObject({ "enabled:a": true, "enabled:b": false });
  expect(runtime.isRunning("b")).toBe(false);

  await setSafeMode(true);
  await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
});
