import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

/** Text that would not grow with the user's font size, or a box that could not grow with its text. */
const FIXED = /(?<![\w-])(font(-size)?\s*:[^;{}]*\dpx|(line-)?height\s*:\s*[\d.]+px)/;

/** Boxes without text: the group color dot, the drop line. */
const NO_TEXT = /[^{}]*::(before|after)\s*\{[^{}]*\}/g;

const sheets = readdirSync("static", { recursive: true }).filter((name) => name.endsWith(".css"));

test("no stylesheet fixes a font size or height in px", () => {
  expect(sheets.length).toBeGreaterThan(0);
  for (const name of sheets) {
    const css = readFileSync(`static/${name}`, "utf8").replace(NO_TEXT, "");
    expect(css.match(FIXED)?.[0], name).toBeUndefined();
  }
});

test("the check finds what it looks for", () => {
  for (const css of ["a{font-size:14px}", "a{font:\n 13px serif}", "a{height:32px}"])
    expect(css).toMatch(FIXED);
  for (const css of ["a{min-height:32px}", "a{font-size:0.875rem;width:2px}"])
    expect(css).not.toMatch(FIXED);
});
