import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the privacy policy names every permission of the manifest", () => {
  const manifest = JSON.parse(read("static/manifest.json"));
  const policy = read("PRIVACY.md");
  const declared = [
    ...manifest.permissions,
    ...manifest.optional_permissions,
    ...manifest.optional_host_permissions,
  ];
  // The first cell of a table row. The formatter pads the cells.
  const listed = [...policy.matchAll(/^\| `([^`]+)` +\|/gm)].map(([, name]) => name);
  expect(declared.filter((name) => !listed.includes(name))).toEqual([]);
});
