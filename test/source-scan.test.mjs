import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

/** The other half of `hostile-page.test.ts`: what the code and the manifest must never do. */

const files = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );
const root = join(import.meta.dirname, "..");
const read = (path) => readFileSync(join(root, path), "utf8");

test("no source turns text into code or markup", () => {
  const forbidden =
    /innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment|DOMParser|srcdoc|document\.write|\beval\s*\(|\bFunction\s*\(|set(Timeout|Interval)\(\s*["'`]|onMessageExternal|onConnectExternal/;
  // Favicons are not used: their address is chosen by the page and would be loaded.
  const unused = /favIconUrl/;
  const bad = files(join(root, "src")).filter((path) => {
    const source = readFileSync(path, "utf8");
    return forbidden.test(source) || unused.test(source);
  });
  expect(bad).toEqual([]);
});

test("the manifest keeps the default content security policy and lets no page in", () => {
  const manifest = JSON.parse(read("static/manifest.json"));
  for (const key of [
    "content_security_policy",
    "web_accessible_resources",
    "externally_connectable",
    "content_scripts",
  ]) {
    expect(manifest, key).not.toHaveProperty(key);
  }
});

test("extension pages load only their own script files", () => {
  const pages = files(join(root, "static")).filter((path) => path.endsWith(".html"));
  expect(pages.length).toBeGreaterThan(0);
  for (const path of pages) {
    const html = readFileSync(path, "utf8");
    expect(html, path).not.toMatch(/\son[a-z]+\s*=|javascript:|(src|href)="(https?:)?\/\//i);
    for (const [tag] of html.matchAll(/<script[^>]*>[^<]*/g)) {
      expect(tag, path).toMatch(/^<script type="module" src="[\w./-]+">$/);
    }
  }
});

test("the content script adds nothing to the page, so a strict page policy has nothing to block", () => {
  const scripts = files(join(root, "src")).filter((path) => path.endsWith(".content.ts"));
  expect(scripts.length).toBeGreaterThan(0);
  for (const path of [...scripts, join(root, "src/core/content.ts")]) {
    expect(readFileSync(path, "utf8"), path).not.toMatch(
      /createElement|appendChild|\.append\(|setAttribute|\.style\b|\bfetch\(|XMLHttpRequest|wrappedJSObject|postMessage/,
    );
  }
});
