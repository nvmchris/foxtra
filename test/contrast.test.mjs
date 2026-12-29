// WCAG 2.2 AA contrast of the colour variables, light and dark: 4.5:1 for text (1.4.3), 3:1 for
// borders and focus rings (1.4.11). Not covered: sidebar.css and forced colours use system colours.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const NON_TEXT = ["--border", "--focus"];

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const ratio = (a, b) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

test("the ratio of black on white is 21", () => {
  expect(ratio("#000000", "#ffffff")).toBeCloseTo(21);
});

test.each(["popup/popup.css", "options.css"])("colours of %s have enough contrast", (path) => {
  const css = readFileSync(`static/${path}`, "utf8");
  // The first :root block is light, the second is the dark override.
  const [light, dark] = [...css.matchAll(/:root\s*{([^}]*)}/g)].map(([, block]) =>
    Object.fromEntries(
      [...block.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6});/g)].map(([, name, hex]) => [name, hex]),
    ),
  );
  expect(Object.keys(dark)).toEqual(Object.keys(light));

  const low = [light, dark].flatMap((colors, scheme) =>
    Object.entries(colors)
      .filter(([name]) => name !== "--bg")
      .filter(([name, hex]) => ratio(hex, colors["--bg"]) < (NON_TEXT.includes(name) ? 3 : 4.5))
      .map(([name]) => `${scheme ? "dark" : "light"} ${name}`),
  );
  expect(low).toEqual([]);
});
