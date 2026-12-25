import { expect, test } from "vitest";
import { storageUsage } from "../src/options/usage";
import { fakeFeature } from "./fake-browser";

test("counts each feature's keys and offers only its cache for clearing", () => {
  const [tab, tabs, rest] = storageUsage([fakeFeature("tab"), fakeFeature("tabs")], {
    "enabled:tab": true,
    "tab.cache.icons": "é",
    "tab:state": 1,
    "tab.size": 2,
    "tabs.list": [],
    "core.errors": [],
  });
  expect(tab).toMatchObject({ cached: ["tab.cache.icons"] });
  expect(tab.bytes).toBe(15 + 19 + 10 + 9);
  expect(tabs).toMatchObject({ bytes: 11, cached: [] });
  expect(rest.bytes).toBe(13);
});
