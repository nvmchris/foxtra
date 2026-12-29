import { expect, test } from "vitest";
import type { Migration } from "../src/core/migrations";
import { setting } from "../src/core/settings";
import { parseImport, summarize } from "../src/options/import";
import { fakeFeature } from "./fake-browser";

const size = setting("a.size", 1, (v) => typeof v === "number");
const all = [
  fakeFeature("a", {
    name: "A",
    siteRules: true,
    settings: [{ setting: size, control: { type: "number", label: "Size" } }],
  }),
];
const file = (parts: object = {}) =>
  JSON.stringify({ schemaVersion: 0, settings: {}, features: {}, ...parts });

test.each([
  "nonsense",
  "[]",
  file({ settings: [] }),
  file({ schemaVersion: -1 }),
  file({ schemaVersion: 1 }),
  file({ features: { a: "yes" } }),
  file({ settings: { "a.size": "big" } }),
  file({ settings: { "a.siteRules": { "exa mple": "allow" } } }),
])("rejects %s", async (text) => {
  await expect(parseImport(text, all)).rejects.toThrow();
});

test("converts an older file, leaves unknown keys out and says what changes", async () => {
  const rename: Migration = ({ "a.old": old, ...data }) => ({ ...data, "a.size": old });
  const parsed = await parseImport(
    file({ settings: { "a.old": 4, "core.backups": [] }, features: { a: true, gone: true } }),
    all,
    [rename],
  );
  expect(parsed).toEqual({
    values: { "enabled:a": true, "a.size": 4 },
    ignored: ["core.backups", "enabled:gone"],
  });
  expect(summarize(all, { "a.size": 4 }, parsed)).toEqual([
    "Switches on A",
    "Ignores entries this version does not know: core.backups and enabled:gone",
  ]);
});
