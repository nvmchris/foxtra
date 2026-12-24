import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { on } from "../src/core/feature";
import { enableFeature } from "../src/core/permissions";
import { readStatus, setEnabled } from "../src/core/state";
import { fakeBrowser, fakeFeature } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
beforeEach(() => {
  fake = fakeBrowser();
});

test("stops on revocation, reports what is missing and resumes when granted", async () => {
  const start = vi.fn();
  const stop = vi.fn();
  const feature = fakeFeature("a", { permissions: ["tabs"], start, stop });
  const other = fakeFeature("b", { start: vi.fn(), stop: vi.fn() });
  const runtime = boot([feature, other]);
  await enableFeature(other, []);
  await enableFeature(feature, []);
  await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());

  fake.browser.permissions.revoke("tabs");
  await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
  expect(runtime.isRunning("b")).toBe(true);
  expect((await readStatus([feature]))[0]).toEqual({
    id: "a",
    enabled: true,
    active: false,
    missing: { permissions: ["tabs"], origins: [] },
  });

  await enableFeature(feature, []);
  await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(2));
});

test("a permission check that throws only keeps its own feature off", async () => {
  vi.spyOn(fake.browser.permissions, "contains").mockRejectedValue(new Error("bad pattern"));
  await setEnabled("bad", true);
  await setEnabled("good", true);
  const good = vi.fn();
  const runtime = boot([
    fakeFeature("bad", { origins: ["not a pattern"] }),
    fakeFeature("good", { start: good }),
  ]);
  await vi.waitFor(() => expect(good).toHaveBeenCalled());
  expect(runtime.isRunning("bad")).toBe(false);
});

test("events and messages are not left waiting if the settings cannot be read", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(fake.browser.storage.local, "get").mockRejectedValue(new Error("storage broken"));
  const listener = vi.fn();
  boot([fakeFeature("a", { listeners: [on(() => fake.browser.runtime.onStartup, listener)] })]);
  await Promise.all(fake.browser.runtime.onStartup.emit());
  expect(listener).not.toHaveBeenCalled();
});
