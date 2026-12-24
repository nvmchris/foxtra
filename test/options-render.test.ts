import { describe, expect, test } from "vitest";
import type { FeatureStatus } from "../src/core/state";
import { groupByCategory, stopReason } from "../src/options/render";

const item = (id: string, category?: string) => ({ id, category });

describe("groupByCategory", () => {
  test("groups by category, in the order of the categories", () => {
    const groups = groupByCategory([item("a", "tabgroups"), item("b", "tabs"), item("c", "tabs")]);
    expect(groups.map((g) => [g.title, g.items.map((i) => i.id)])).toEqual([
      ["Tabs", ["b", "c"]],
      ["Tab groups", ["a"]],
    ]);
  });

  test("leaves out empty categories", () => {
    const groups = groupByCategory([item("a", "privacy")]);
    expect(groups.map((g) => g.key)).toEqual(["privacy"]);
  });

  test("puts features without a known category in a fallback group last", () => {
    const groups = groupByCategory([item("x"), item("y", "unknown"), item("z", "tabs")]);
    expect(groups.map((g) => g.title)).toEqual(["Tabs", "Other"]);
    expect(groups[1]?.items.map((i) => i.id)).toEqual(["x", "y"]);
  });

  test("returns no groups for no features", () => {
    expect(groupByCategory([])).toEqual([]);
  });
});

describe("stopReason", () => {
  const base: FeatureStatus = {
    id: "a",
    enabled: true,
    active: true,
    missing: { permissions: [], origins: [] },
  };

  test("nothing for a feature that is not selected or is running", () => {
    expect(stopReason({ ...base, enabled: false, active: false }, false)).toBeUndefined();
    expect(stopReason(base, false)).toBeUndefined();
  });

  test("names the missing permission", () => {
    const status: FeatureStatus = {
      ...base,
      active: false,
      missing: { permissions: ["tabs"], origins: [] },
    };
    expect(stopReason(status, false)).toBe('Stopped. It needs the "tabs" permission.');
  });
});
