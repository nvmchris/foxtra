import { beforeEach, expect, test } from "vitest";
import { enableFeature } from "../src/core/permissions";
import { type FeatureStatus, readStatus, setEnabled } from "../src/core/state";
import { stopReason } from "../src/options/render";
import { fakeBrowser, fakeFeature } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
beforeEach(() => {
  fake = fakeBrowser();
});

const statusOf = async (id: string, all: ReturnType<typeof fakeFeature>[]) => {
  const status = (await readStatus(all)).find((s) => s.id === id);
  if (!status) throw new Error(`no status for ${id}`);
  return status;
};

test("a revoked feature stays selected, shows why, and can be switched off", async () => {
  const feature = fakeFeature("a", { permissions: ["tabs"] });
  await enableFeature(feature, []);
  fake.browser.permissions.revoke("tabs");

  const stopped = await statusOf("a", [feature]);
  expect(stopped.enabled).toBe(true);
  expect(stopped.active).toBe(false);
  expect(stopReason(stopped, false)).toBe('Stopped. It needs the "tabs" permission.');

  await setEnabled("a", false);
  const off = await statusOf("a", [feature]);
  expect(off.enabled).toBe(false);
  expect(stopReason(off, false)).toBeUndefined();
});

test("a feature stopped by a conflict stays selected, shows why, and can be switched off", async () => {
  const a = fakeFeature("a", { conflicts: ["b"] });
  const b = fakeFeature("b");
  await setEnabled("a", true);
  await setEnabled("b", true);

  const stopped = await statusOf("b", [a, b]);
  expect(stopped.enabled).toBe(true);
  expect(stopped.active).toBe(false);
  expect(stopReason(stopped, false)).toBe("b cannot be on together with a. Switch a off first.");

  await setEnabled("b", false);
  const off = await statusOf("b", [a, b]);
  expect(off.enabled).toBe(false);
  expect(stopReason(off, false)).toBeUndefined();
});

test("safe mode stops a selected feature with its own reason", () => {
  const status: FeatureStatus = {
    id: "a",
    enabled: true,
    active: false,
    missing: { permissions: [], origins: [] },
  };
  expect(stopReason(status, true)).toBe("Stopped. Safe mode is on.");
  expect(stopReason(status, false)).toBeUndefined();
});
