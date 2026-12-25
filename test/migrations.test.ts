import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { readErrors } from "../src/core/errors";
import { type Migration, migrate, migrations } from "../src/core/migrations";
import { setSetting, setting } from "../src/core/settings";
import { setEnabled } from "../src/core/state";
import { fakeBrowser } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
let data: Record<string, unknown>;
beforeEach(() => {
  fake = fakeBrowser();
  data = fake.browser.storage.local.data;
  migrations.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const rename: Migration = ({ old, ...rest }) => ({ ...rest, renamed: old });
const double: Migration = (d) => ({ ...d, renamed: (d.renamed as number) * 2 });
const fail: Migration = (d) => {
  delete d.old;
  throw new Error("boom");
};

test("stores a schema version, also on empty storage", async () => {
  await migrate();
  expect(data).toEqual({ "core.schemaVersion": 0 });
});

test("runs the missing migrations in order, once", async () => {
  Object.assign(data, { old: 1, keep: true });
  await migrate([rename]);
  await migrate([rename, double]);
  await migrate([rename, double]);
  expect(data).toEqual({ keep: true, renamed: 2, "core.schemaVersion": 2 });
});

test("a failed migration keeps the old data", async () => {
  Object.assign(data, { old: 1 });
  await expect(migrate([rename, fail])).rejects.toThrow("boom");
  expect(data).toEqual({ old: 1 });
});

test("after a failure the extension starts, logs it and does not overwrite settings", async () => {
  Object.assign(data, { "a.x": "old shape" });
  migrations.push(fail);
  await boot([]).settled();
  await vi.waitFor(async () =>
    expect(await readErrors()).toMatchObject([{ feature: "core", action: "migrate settings" }]),
  );
  await expect(setSetting(setting("a.x", 1, Number.isInteger), 2)).rejects.toThrow(
    "schema version",
  );
  expect(data["a.x"]).toBe("old shape");
});

test("data from a newer version is left alone, reported and not written to", async () => {
  Object.assign(data, { "a.x": { newShape: true }, "core.schemaVersion": 3 });
  await boot([]).settled();
  await vi.waitFor(async () =>
    expect(await readErrors()).toMatchObject([{ feature: "core", action: "migrate settings" }]),
  );
  await expect(setSetting(setting("a.x", 1, Number.isInteger), 2)).rejects.toThrow("version");
  expect(data).toMatchObject({ "a.x": { newShape: true }, "core.schemaVersion": 3 });
});

test("writes made while a migration runs win over its result", async () => {
  Object.assign(data, { legacy: ["a"], stale: 1 });
  const slow: Migration = async ({ legacy, stale, ...rest }) => {
    await setEnabled("a", false);
    await fake.browser.storage.local.set({ stale: 2 });
    return { ...rest, "enabled:a": true, "enabled:b": true };
  };
  await migrate([slow]);
  expect(data).toEqual({
    "enabled:a": false,
    "enabled:b": true,
    stale: 2,
    "core.schemaVersion": 1,
  });
});
