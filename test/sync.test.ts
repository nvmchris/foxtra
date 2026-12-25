import { beforeEach, expect, test, vi } from "vitest";
import { setting } from "../src/core/settings";
import { readBackups } from "../src/core/snapshot";
import { startSync, syncSettings } from "../src/core/sync";
import { fakeBrowser, fakeFeature } from "./fake-browser";

const isNumber = (v: unknown) => typeof v === "number";
const number = (key: string) => ({
  setting: setting(key, 0, isNumber),
  control: { type: "number", label: key } as const,
});
const all = [fakeFeature("a", { settings: [number("a.x"), number("a.y")] })];
let storage: ReturnType<typeof fakeBrowser>["browser"]["storage"];

beforeEach(async () => {
  storage = fakeBrowser().browser.storage;
  await storage.local.set({ "core.schemaVersion": 0, "a.x": 1, "a.y": 2 });
});

test("does nothing until switched on", async () => {
  await syncSettings(all);
  expect(storage.sync.data).toEqual({});
});

test("first run takes the account's values, later changes go both ways", async () => {
  await storage.sync.set({ "core.schemaVersion": 0, "a.x": 10, "enabled:a": "junk" });
  await storage.local.set({ "core.sync.on": true });
  await syncSettings(all);
  expect(storage.local.data).toMatchObject({ "a.x": 10, "a.y": 2 });
  expect(storage.sync.data).toMatchObject({ "a.x": 10, "a.y": 2 });
  expect((await readBackups())[0]).toMatchObject({ reason: "sync", values: { "a.x": 1 } });

  await storage.local.set({ "a.x": 11, "a.y": 3 });
  await storage.sync.set({ "a.y": 4 }); // Changed elsewhere too: the account wins.
  await syncSettings(all);
  expect(storage.sync.data).toMatchObject({ "a.x": 11, "a.y": 4 });
  expect(storage.local.data["a.y"]).toBe(4);

  await storage.sync.remove("a.x"); // Reset on another device.
  await syncSettings(all);
  expect(storage.local.data).not.toHaveProperty("a.x");

  await storage.sync.remove(["core.schemaVersion", "a.y"]); // The account was wiped.
  await syncSettings(all);
  expect(storage.local.data["a.y"]).toBe(4);
  expect(storage.sync.data["a.y"]).toBe(4);
});

test("shows a quota error, sends again later, and stays away from newer data", async () => {
  await storage.local.set({ "core.sync.on": true });
  const set = vi.spyOn(storage.sync, "set").mockRejectedValueOnce(new Error("QuotaExceededError"));
  await syncSettings(all);
  expect(storage.local.data["core.sync.error"]).toContain("full");
  expect(storage.sync.data).toEqual({});
  await syncSettings(all);
  expect(storage.sync.data["a.x"]).toBe(1);
  expect(storage.local.data["core.sync.error"]).toBe("");

  const write = vi.spyOn(storage.local, "set");
  await syncSettings(all);
  expect(write).not.toHaveBeenCalled();

  await storage.sync.set({ "core.schemaVersion": 1, "a.x": 99 });
  set.mockClear();
  await syncSettings(all);
  expect(set).not.toHaveBeenCalled();
  expect(storage.local.data["a.x"]).toBe(1);
});

test("runs on its own when a setting or the account changes", async () => {
  await storage.local.set({ "core.sync.on": true });
  startSync(all, Promise.resolve());
  await vi.waitFor(() => expect(storage.sync.data["a.x"]).toBe(1));
  await storage.local.set({ "a.x": 5 });
  await vi.waitFor(() => expect(storage.sync.data["a.x"]).toBe(5));
  await storage.sync.set({ "a.x": 6 });
  await vi.waitFor(() => expect(storage.local.data["a.x"]).toBe(6));
});

test("one value too large for Sync does not hold back the others", async () => {
  const list = setting<string[]>("a.list", [], Array.isArray);
  const control = { type: "list", label: "list" } as const;
  const features = [fakeFeature("a", { settings: [number("a.x"), { setting: list, control }] })];
  await storage.local.set({ "core.sync.on": true, "a.list": ["x".repeat(9000)] });
  await syncSettings(features);
  expect(storage.sync.data["a.x"]).toBe(1);
  expect(storage.sync.data).not.toHaveProperty("a.list");
  expect(storage.local.data["core.sync.error"]).toContain("8 KB");
  expect(storage.local.data["a.list"]).toHaveLength(1);
});
