import { beforeEach, expect, test, vi } from "vitest";
import {
  createProfile,
  deleteProfile,
  readProfiles,
  renameProfile,
  switchProfile,
} from "../src/core/profiles";
import { readBackups } from "../src/core/snapshot";
import { fakeBrowser, fakeFeature } from "./fake-browser";

const all = [fakeFeature("a"), fakeFeature("b")];
let local: ReturnType<typeof fakeBrowser>["browser"]["storage"]["local"];

beforeEach(async () => {
  local = fakeBrowser().browser.storage.local;
  await local.set({ "core.schemaVersion": 0, "enabled:a": true });
});

const id = async (name: string) =>
  (await readProfiles()).list.find((p) => p.name === name)?.id as string;

test("switching keeps each profile's own settings, in one write", async () => {
  expect(await createProfile(all, "Work")).toBeUndefined();
  expect(await createProfile(all, "Home")).toBeUndefined();
  expect(await createProfile(all, "work")).toContain("already");
  await local.set({ "enabled:a": false, "enabled:b": true });

  const before = structuredClone(local.data);
  const set = vi.spyOn(local, "set").mockRejectedValueOnce(new Error("full"));
  await expect(switchProfile(all, await id("Work"))).rejects.toThrow("full");
  expect(local.data).toEqual(before);

  set.mockClear();
  await switchProfile(all, await id("Work"));
  expect(set).toHaveBeenCalledTimes(1);
  expect(local.data["enabled:a"]).toBe(true);
  expect(local.data).not.toHaveProperty("enabled:b");

  await switchProfile(all, await id("Home"));
  expect(local.data["enabled:b"]).toBe(true);
  expect(local.data["enabled:a"]).toBe(false);
  expect(await readBackups()).toEqual([]);
});

test("rename and delete; live settings are backed up when no profile holds them", async () => {
  await createProfile(all, "Work");
  await createProfile(all, "Home");
  await renameProfile(await id("Work"), " Job ");
  await deleteProfile(await id("Home"));
  expect((await readProfiles()).list.map((p) => p.name)).toEqual(["Job"]);
  expect(local.data["enabled:a"]).toBe(true);

  await local.set({ "enabled:b": true });
  await switchProfile(all, await id("Job"));
  expect((await readBackups())[0]).toMatchObject({
    reason: "profile",
    values: { "enabled:a": true, "enabled:b": true },
  });
});
