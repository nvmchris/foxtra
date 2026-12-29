// Plain JavaScript: it reads the sources as text, outside the extension's types.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, test } from "vitest";

/** Finds missing and unused messages, broken placeholders and text that skipped the locale file. */

const root = join(import.meta.dirname, "..");
const files = (dir) =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name))
      : [relative(root, join(root, dir, entry.name))],
  );
const read = (path) => readFileSync(join(root, path), "utf8");
const messagesOf = (locale) => JSON.parse(read(`static/_locales/${locale}/messages.json`));

const english = messagesOf("en");
const sources = files("src").filter((path) => path.endsWith(".ts"));
const pages = files("static").filter((path) => path.endsWith(".html"));

/** Calls, markup and manifest entries that name a message; all of them must have it. */
const REFERENCES = [/\bt\(\s*"(\w+)"/g, /\bdata-i18n(?:-aria-label)?="(\w+)"/g, /__MSG_(\w+?)__/g];
const PLURAL = /\bplural\(\s*"(\w+)"/g;

const texts = [...sources, ...pages, "static/manifest.json"].map(read).join("\n");

/** Keys that the texts name but `keys` lacks. */
function missing(keys, text) {
  const direct = REFERENCES.flatMap((pattern) => [...text.matchAll(pattern)].map((m) => m[1]));
  const forms = [...text.matchAll(PLURAL)].flatMap((m) => [`${m[1]}_one`, `${m[1]}_other`]);
  return [...direct, ...forms].filter((key) => !keys.includes(key));
}

/** Keys that nothing names. Keys kept in tables and ternaries count as string literals. */
function unused(keys, text) {
  return keys.filter((key) => {
    const base = key.replace(/_(one|other)$/, "");
    return !new RegExp(`"${base}"|__MSG_${key}__`).test(text);
  });
}

/** What is wrong with the placeholders of one message. */
function placeholderProblems(key, { message, placeholders = {} }) {
  const used = new Set(
    [...message.replaceAll("$$", "").matchAll(/\$(\w+)\$/g)].map((m) => m[1].toLowerCase()),
  );
  const defined = Object.keys(placeholders);
  const contents = defined.map((name) => placeholders[name].content).sort();
  return [
    ...[...used].filter((name) => !defined.includes(name)).map((name) => `${name} not defined`),
    // The singular may leave out the count.
    ...defined
      .filter((name) => !used.has(name) && !key.endsWith("_one"))
      .map((name) => `${name} not used`),
    ...(contents.every((content, i) => content === `$${i + 1}`) ? [] : ["contents not $1..$n"]),
  ];
}

const locales = readdirSync(join(root, "static/_locales"));
/** Each placeholder with the value it takes, as in `name=$1`. */
const slots = (entry) =>
  Object.entries(entry.placeholders ?? {})
    .map(([name, { content }]) => `${name}=${content}`)
    .sort();

test("every named message exists", () => {
  expect(missing(Object.keys(english), texts)).toEqual([]);
});

test("every message is used", () => {
  expect(unused(Object.keys(english), texts)).toEqual([]);
});

test("keys differ by more than case, which Firefox ignores", () => {
  const keys = Object.keys(english).map((key) => key.toLowerCase());
  expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
});

test("every locale has the same keys as English", () => {
  expect(locales).toContain("de");
  for (const locale of locales) {
    expect(Object.keys(messagesOf(locale)).sort(), locale).toEqual(Object.keys(english).sort());
  }
});

test("placeholders match, also between plural forms and locales", () => {
  const problems = [];
  for (const locale of locales) {
    for (const [key, entry] of Object.entries(messagesOf(locale))) {
      for (const problem of placeholderProblems(key, entry)) {
        problems.push(`${locale} ${key}: ${problem}`);
      }
      const other = english[key.replace(/_one$/, "_other")];
      if (!other || slots(entry).join() !== slots(other).join()) {
        problems.push(`${locale} ${key}: other placeholders than in English`);
      }
    }
  }
  expect(problems).toEqual([]);
});

/** A literal with two letters in a row, outside `${...}`. */
const WORDS = String.raw`(?:"[^"\n]*[A-Za-z]{2}[^"\n]*"|'[^'\n]*[A-Za-z]{2}[^'\n]*'|\x60(?:\$\{[^}]*\}|[^\x60$])*?[A-Za-z]{2}[^\x60]*\x60)`;
const VISIBLE = [
  `\\.(textContent|innerText|title|placeholder|ariaLabel)\\s*=(?!=)\\s*${WORDS}`,
  `setAttribute\\(\\s*"(aria-label|aria-description|title|placeholder|alt)",\\s*${WORDS}`,
  // Metadata, menu entries, notifications and results.
  `\\b(label|title|message|reason|description|name):\\s*(?!"\\w*Error")(?:"[A-Z]|'[A-Z]|\\x60[A-Z])`,
  `\\b(window\\.)?(alert|confirm|prompt)\\(\\s*${WORDS}`,
  `\\bnew Option\\(\\s*${WORDS}`,
].map((pattern) => new RegExp(pattern, "g"));

const visibleIn = (source) =>
  VISIBLE.flatMap((pattern) => [...source.matchAll(pattern)].map((m) => m[0]));

/** Text nodes and text attributes left in a page. */
const textIn = (html) =>
  [
    ...html.replace(/<!--.*?-->/gs, "").matchAll(/>([^<]*[A-Za-z][^<]*)</g),
    ...html.matchAll(/\s(?:aria-label|title|placeholder|alt)="([^"]*)"/g),
  ].map((m) => m[1].trim());

test("no visible text is left in the code", () => {
  const found = sources.flatMap((path) => visibleIn(read(path)).map((hit) => `${path}: ${hit}`));
  expect(found).toEqual([]);
});

test("no visible text is left in the pages and the manifest", () => {
  const found = pages.flatMap((path) => textIn(read(path)).map((hit) => `${path}: ${hit}`));
  expect(found).toEqual([]);
  const manifest = JSON.parse(read("static/manifest.json"));
  const shown = [
    manifest.name,
    manifest.description,
    manifest.action.default_title,
    manifest.sidebar_action.default_title,
    ...Object.values(manifest.commands).map((command) => command.description),
  ];
  expect(shown.filter((text) => !/^__MSG_\w+__$/.test(text))).toEqual([]);
});

test("the checks catch what they look for", () => {
  expect(missing(["a"], 't("a"); t("b"); plural("c", 1)')).toEqual(["b", "c_one", "c_other"]);
  expect(unused(["a", "b", "c_one"], 't("a"); plural("c", 1)')).toEqual(["b"]);
  expect(placeholderProblems("k", { message: "$A$ $$" })).toEqual(["a not defined"]);
  expect(visibleIn('el.textContent = "Saved."; const x = { label: "Open" };')).toHaveLength(2);
  // biome-ignore lint/suspicious/noTemplateCurlyInString: source text to scan.
  expect(visibleIn("el.textContent = `${a}: ${b}`; el.title = t(key);")).toEqual([]);
  expect(textIn('<p title="Hi">Hello</p><p data-i18n="x"></p>')).toEqual(["Hello", "Hi"]);
});
