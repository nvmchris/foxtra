import { expect, test } from "vitest";
import { clampRowHeight, DEFAULT_ROW_HEIGHT, rowHeight } from "../src/features/sidebar-compact";
import { applyCompact, type CompactRoot } from "../src/sidebar/compact";

test("row height is clamped to 24 to 48 px, and a non-number gives the default", () => {
  expect(clampRowHeight(10)).toBe(24);
  expect(clampRowHeight(24)).toBe(24);
  expect(clampRowHeight(36.4)).toBe(36);
  expect(clampRowHeight(60)).toBe(48);
  expect(clampRowHeight("30")).toBe(DEFAULT_ROW_HEIGHT);
  expect(clampRowHeight(Number.NaN)).toBe(DEFAULT_ROW_HEIGHT);
  expect(clampRowHeight(undefined)).toBe(DEFAULT_ROW_HEIGHT);
});

test("the stored row height accepts numbers only", () => {
  expect(rowHeight.isValid(30)).toBe(true);
  expect(rowHeight.isValid("30")).toBe(false);
  expect(rowHeight.isValid(Number.POSITIVE_INFINITY)).toBe(false);
});

function fakeRoot() {
  const attributes = new Map<string, string>();
  const properties = new Map<string, string>();
  const root: CompactRoot = {
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
    style: {
      setProperty: (name, value) => properties.set(name, value),
      removeProperty: (name) => properties.delete(name),
    },
  };
  return { root, attributes, properties };
}

test("applying the mode sets the attribute and the row height, live", () => {
  const { root, attributes, properties } = fakeRoot();
  applyCompact(root, true, 32);
  expect(attributes.get("data-compact")).toBe("");
  expect(properties.get("--row-height")).toBe("32px");
  applyCompact(root, true, 40);
  expect(properties.get("--row-height")).toBe("40px");
});

test("switching the mode off removes both, so the normal row returns", () => {
  const { root, attributes, properties } = fakeRoot();
  applyCompact(root, true, 32);
  applyCompact(root, false, 32);
  expect(attributes.has("data-compact")).toBe(false);
  expect(properties.has("--row-height")).toBe(false);
});
