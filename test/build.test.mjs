// Plain JavaScript: it runs build.mjs with Node, outside the extension's types.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, test } from "vitest";

const script = resolve("build.mjs");
let dir;
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Runs the build in a throwaway project and returns the built version. */
function build(pkg, manifest = {}) {
  dir = mkdtempSync(join(tmpdir(), "foxtra-"));
  mkdirSync(join(dir, "src"));
  mkdirSync(join(dir, "static"));
  writeFileSync(join(dir, "src/background.ts"), "");
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  writeFileSync(join(dir, "static/manifest.json"), JSON.stringify(manifest));
  execFileSync(process.execPath, [script], { cwd: dir, stdio: "pipe" });
  return JSON.parse(readFileSync(join(dir, "dist/manifest.json"), "utf8")).version;
}

test("the manifest gets the version of package.json", () => {
  expect(build({ version: "1.2.3" })).toBe("1.2.3");
});

test.each([undefined, "", "1.2.3-beta.1", "01.2", "1.2.3.4.5", 2])(
  "fails without a valid version in package.json (%j)",
  (version) => {
    expect(() => build({ version })).toThrow("version in package.json");
  },
);

test("fails if the static manifest has its own version", () => {
  expect(() => build({ version: "1.2.3" }, { version: "1.2.3" })).toThrow("Remove version");
});
