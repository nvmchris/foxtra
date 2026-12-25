import { beforeEach, expect, test, vi } from "vitest";
import { type Migration, migrate } from "../src/core/migrations";
import { setting } from "../src/core/settings";
import { migrationBackup, readBackups, replaceSettings, writeSettings } from "../src/core/snapshot";
import { fakeBrowser, fakeFeature } from "./fake-browser";

const isNumber = (v: unknown) => typeof v === "number";
const size = setting("a.size", 1, isNumber);
const all = [
  fakeFeature("a", {
    siteRules: true,
    settings: [{ setting: size, control: { type: "number", label: "Size" } }],
  }),
];
const rename: Migration = ({ "a.old": old, ...data }) =>
  old === undefined ? data : { ...data, "a.size": old };

let local: ReturnType<typeof fakeBrowser>["browser"]["storage"]["local"];
beforeEach(async () => {
  local = fakeBrowser().browser.storage.local;
  await local.set({ "core.schemaVersion": 0 });
});

test("a change is one write with a backup, and only the last five are kept", async () => {
  await local.set({ "a.size": 2, "enabled:a": true, "sessions-save.list": [1] });
  const set = vi.spyOn(local, "set");
  await writeSettings(all, { "a.size": undefined, "enabled:a": false }, { reason: "reset" });
  expect(set).toHaveBeenCalledTimes(1);
  expect(local.data["a.size"]).toBeUndefined();
  expect((await readBackups())[0].values).toEqual({ "a.size": 2, "enabled:a": true });

  await replaceSettings(all, (await readBackups())[0], { reason: "restore" });
  expect(local.data).toMatchObject({ "a.size": 2, "enabled:a": true, "sessions-save.list": [1] });

  for (let n = 3; n < 10; n++) await writeSettings(all, { "a.size": n }, { reason: "import" });
  expect((await readBackups()).map((b) => b.values["a.size"])).toEqual([8, 7, 6, 5, 4]);
  // Nothing changes, so nothing is pushed out.
  await writeSettings(all, { "a.size": 9 }, { reason: "import" });
  expect((await readBackups())[0].values["a.size"]).toBe(8);
});

test("a failed write changes nothing", async () => {
  await local.set({ "a.size": 2, "enabled:a": true });
  const before = structuredClone(local.data);
  vi.spyOn(local, "set").mockRejectedValue(new Error("full"));
  await expect(
    replaceSettings(all, { schemaVersion: 0, values: {} }, { reason: "restore" }),
  ).rejects.toThrow("full");
  expect(local.data).toEqual(before);
});

test("a migration keeps the old values and an old backup is converted on restore", async () => {
  await local.set({ "a.old": 3, "sessions-save.list": [1] });
  await migrate([rename], migrationBackup(all));
  const [backup] = await readBackups();
  expect(backup).toMatchObject({ reason: "migration", schemaVersion: 0, values: { "a.old": 3 } });
  expect(backup.values).not.toHaveProperty("sessions-save.list");

  await local.set({ "a.size": 7 });
  await replaceSettings(all, backup, { reason: "restore", list: [rename] });
  expect(local.data["a.size"]).toBe(3);
});

test("a migration that fails, or does not run, keeps no backup", async () => {
  await local.set({ "a.size": 2 });
  const broken: Migration = () => {
    throw new Error("broken");
  };
  await expect(migrate([broken], migrationBackup(all))).rejects.toThrow("broken");
  await local.remove("core.schemaVersion");
  await migrate([], migrationBackup(all));
  expect(await readBackups()).toEqual([]);
});
