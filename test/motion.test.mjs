import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { scrollBehavior } from "../src/shared/motion";

/** CSS that moves something. */
const CSS_MOTION =
  /(?<![\w-])(-\w+-)?(transition|animation)(-[a-z-]+)?\s*:|@(-\w+-)?keyframes|scroll-behavior\s*:\s*smooth/i;
/** The same in scripts and markup: injected styles, style properties, SVG and Web Animations. */
const CODE_MOTION = new RegExp(
  [
    CSS_MOTION.source,
    /["'`]smooth["'`]/.source,
    /\.animate\(/.source,
    /\.style\.(transition|animation|scrollBehavior)/.source,
    /["'](transition|animation)(-[a-z-]+)?["']/.source,
    /<animate/.source,
  ].join("|"),
  "i",
);

/** Removes comments and the blocks that only apply when motion is welcome. */
function unguarded(css) {
  let rest = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const guard = /@media\s*\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)\s*\{/;
  for (let match = guard.exec(rest); match; match = guard.exec(rest)) {
    let end = match.index + match[0].length;
    for (let depth = 1; depth > 0 && end < rest.length; end++) {
      if (rest[end] === "{") depth++;
      else if (rest[end] === "}") depth--;
    }
    rest = rest.slice(0, match.index) + rest.slice(end);
  }
  return rest;
}

const files = (dir) =>
  readdirSync(dir, { recursive: true }).map((name) => `${dir}/${name.replaceAll("\\", "/")}`);
const read = (path) => readFileSync(path, "utf8");

test("no stylesheet moves anything outside a reduced motion guard", () => {
  const sheets = [...files("static"), ...files("src")].filter((path) => path.endsWith(".css"));
  expect(sheets).toContain("static/sidebar/sidebar.css");
  expect(sheets.filter((path) => CSS_MOTION.test(unguarded(read(path))))).toEqual([]);
});

test("no script or page asks for motion, except through shared/motion.ts", () => {
  const sources = [...files("src"), ...files("static")].filter(
    (path) => /\.(ts|js|html|svg)$/.test(path) && path !== "src/shared/motion.ts",
  );
  expect(sources).toContain("src/options/options.ts");
  expect(sources.filter((path) => CODE_MOTION.test(read(path)))).toEqual([]);
});

test("the scan finds unguarded motion and accepts guarded motion", () => {
  const guard = "@media (prefers-reduced-motion: no-preference)";
  for (const css of ["a { transition: color 1s; }", "a{animation-name:x}", "@keyframes x {}"]) {
    expect(CSS_MOTION.test(unguarded(css))).toBe(true);
    expect(CSS_MOTION.test(unguarded(`${guard} { ${css} }`))).toBe(false);
    expect(CSS_MOTION.test(unguarded(`${guard} {} ${css}`))).toBe(true);
  }
  for (const code of [
    'scrollTo({ behavior: "smooth" })',
    "row.animate(frames, 200)",
    'row.style.transition = "top 1s"',
    'style.setProperty("animation", value)',
    'insertCSS({ css: "a { transition: all 1s }" })',
  ]) {
    expect(CODE_MOTION.test(code)).toBe(true);
  }
});

test("scrolling is smooth only without the reduced motion preference", () => {
  const behavior = (matches) => {
    globalThis.window = { matchMedia: () => ({ matches }) };
    return scrollBehavior();
  };
  try {
    expect(behavior(false)).toBe("smooth");
    expect(behavior(true)).toBe("auto");
  } finally {
    delete globalThis.window;
  }
});
