import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { readInstall, recordInstall } from "../src/core/lifecycle";
import { fakeBrowser, fakeFeature } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
beforeEach(() => {
  fake = fakeBrowser();
});

test("tells a first install from a version update", async () => {
  boot([]);
  fake.browser.runtime.onInstalled.emit({ reason: "install" });
  await vi.waitFor(async () =>
    expect(await readInstall()).toEqual({ kind: "install", version: "2.0.0" }),
  );
  await recordInstall({ reason: "update", previousVersion: "1.0.0" });
  expect(await readInstall()).toEqual({
    kind: "update",
    version: "2.0.0",
    previousVersion: "1.0.0",
  });
});

test("ignores reloads and browser updates", async () => {
  await recordInstall({ reason: "update", previousVersion: "2.0.0" });
  await recordInstall({ reason: "browser_update" });
  expect(await readInstall()).toBeUndefined();
});

test("an update never resets settings", async () => {
  const settings = { "enabled:a": true, "a.delay": 7, "core.safeMode": true };
  await fake.browser.storage.local.set(settings);
  // The real path: the background boots and Firefox fires onInstalled.
  const runtime = boot([fakeFeature("a")]);
  fake.browser.runtime.onInstalled.emit({ reason: "update", previousVersion: "1.0.0" });
  await vi.waitFor(async () => expect(await readInstall()).toMatchObject({ kind: "update" }));
  await runtime.settled();
  expect(fake.browser.storage.local.data).toMatchObject(settings);
});
