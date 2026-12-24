/// <reference types="vite/client" />
import { expect, test } from "vitest";
import manifest from "../static/manifest.json";

// Files under static/ that the build copies to dist/, found by Vite at test time.
const files = Object.keys(import.meta.glob("../static/**/*", { query: "?url", import: "default" }));
const exists = (path: string) => files.includes(`../static/${path}`);

test("theme icons have a light and a dark file for each size, and the files exist", () => {
  const entries = manifest.action.theme_icons;
  expect(entries.map((e) => e.size)).toEqual([16, 32]);
  for (const entry of entries) {
    expect(exists(entry.light)).toBe(true);
    expect(exists(entry.dark)).toBe(true);
  }
});

test("the default icon exists", () => {
  for (const path of Object.values(manifest.action.default_icon)) {
    expect(exists(path)).toBe(true);
  }
});
