import { describe, expect, test } from "vitest";
import { filterFeatures } from "../src/options/search";

const metas = [
  { id: "a", name: "Tab groups", description: "Group tabs by site." },
  { id: "b", name: "Unload inactive", description: "Free memory from idle TABS." },
  { id: "c", name: "Sort tabs", description: "Order the tab strip." },
];
const ids = (list: { id: string }[]) => list.map((m) => m.id);

describe("filterFeatures", () => {
  test("matches the name", () => {
    expect(ids(filterFeatures(metas, "groups"))).toEqual(["a"]);
  });

  test("matches the description", () => {
    expect(ids(filterFeatures(metas, "memory"))).toEqual(["b"]);
  });

  test("ignores case and surrounding whitespace", () => {
    expect(ids(filterFeatures(metas, "  TAB GROUPS  "))).toEqual(["a"]);
  });

  test("returns nothing when no feature matches", () => {
    expect(filterFeatures(metas, "wibble")).toEqual([]);
  });

  test("an empty or blank query keeps every feature in order", () => {
    expect(ids(filterFeatures(metas, ""))).toEqual(["a", "b", "c"]);
    expect(ids(filterFeatures(metas, "   "))).toEqual(["a", "b", "c"]);
  });
});
