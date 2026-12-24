import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { getSetting, onSetting, setSetting, setting, watchSetting } from "../src/core/settings";
import { setEnabled } from "../src/core/state";
import { fakeBrowser, fakeFeature } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
beforeEach(() => {
  fake = fakeBrowser();
});

const delay = setting("a.delay", 5, (v) => typeof v === "number" && v > 0);
const list = setting<string[]>("a.list", [], Array.isArray);

test("falls back to the default for missing or invalid values", async () => {
  expect(await getSetting(delay)).toBe(5);
  for (const bad of ["7", -1, null]) {
    await fake.browser.storage.local.set({ "a.delay": bad });
    expect(await getSetting(delay)).toBe(5);
  }
  await setSetting(delay, 7);
  expect(await getSetting(delay)).toBe(7);
  await expect(setSetting(delay, -2)).rejects.toThrow("a.delay");
  (await getSetting(list)).push("x");
  expect(await getSetting(list)).toEqual([]);
});

test("notifies pages of changes until they stop watching", async () => {
  const seen = vi.fn();
  const stop = watchSetting(delay, seen);
  await setSetting(delay, 8);
  await fake.browser.storage.local.set({ other: 1 });
  await fake.browser.storage.local.remove("a.delay");
  stop();
  await setSetting(delay, 9);
  expect(seen.mock.calls).toEqual([[8], [5]]);
});

test("notifies a running feature of changes", async () => {
  const seen = vi.fn();
  const runtime = boot([fakeFeature("a", { listeners: [onSetting(delay, seen)] })]);
  await runtime.settled();
  await setSetting(delay, 2);
  await setEnabled("a", true);
  await vi.waitFor(() => expect(runtime.isRunning("a")).toBe(true));
  await setSetting(delay, 3);
  await vi.waitFor(() => expect(seen).toHaveBeenCalledWith(3));
  expect(seen).not.toHaveBeenCalledWith(2);
});
