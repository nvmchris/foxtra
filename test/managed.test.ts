import { expect, test, vi } from "vitest";
import { getSetting, isLocked, setSetting, setting, watchSetting } from "../src/core/settings";
import { readStatus } from "../src/core/state";
import { fakeBrowser, fakeFeature } from "./fake-browser";

test("managed values override the user's, which stay stored", async () => {
  const { storage } = fakeBrowser().browser;
  const size = setting("a.size", 1, (v) => typeof v === "number");
  await storage.local.set({ "core.schemaVersion": 0, "a.size": 2, "enabled:a": false });
  expect(await getSetting(size)).toBe(2);
  const get = vi.spyOn(storage.managed, "get").mockResolvedValue({ "a.size": "junk" });
  expect(await isLocked(size)).toBe(false);
  get.mockRestore();

  vi.spyOn(storage.managed, "get").mockResolvedValue({ "a.size": 9, "enabled:a": true });
  expect(await getSetting(size)).toBe(9);
  expect(await readStatus([fakeFeature("a")])).toMatchObject([{ enabled: true, locked: true }]);
  await expect(setSetting(size, 3)).rejects.toThrow("managed");

  const seen: number[] = [];
  watchSetting(size, (value) => seen.push(value));
  await storage.local.set({ "a.size": 4 });
  await new Promise((resolve) => setTimeout(resolve));
  expect(seen).toEqual([9]);
  expect(storage.local.data["a.size"]).toBe(4);
});
