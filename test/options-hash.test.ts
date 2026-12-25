import { expect, test } from "vitest";
import { parseHash } from "../src/options/hash";

test("an empty hash names no feature", () => {
  expect(parseHash("")).toBeNull();
  expect(parseHash("#")).toBeNull();
});

test("a known id is read after the #", () => {
  expect(parseHash("#tab-groups")).toBe("tab-groups");
});

test("an unknown id is returned as written, for the page to report", () => {
  expect(parseHash("#xyz")).toBe("xyz");
});

test("an id with spaces is decoded once", () => {
  expect(parseHash("#my%20feature")).toBe("my feature");
});

test("malformed percent encoding names no feature", () => {
  expect(parseHash("#%E0%A4%A")).toBeNull();
});
