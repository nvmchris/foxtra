import { expect, test } from "vitest";
import { getSetting, setting } from "../src/core/settings";
import { writeSettings } from "../src/core/snapshot";
import { planReset } from "../src/options/reset";
import { fakeBrowser, fakeFeature } from "./fake-browser";

const size = setting("a.size", 1, (v) => typeof v === "number");
const a = fakeFeature("a", {
  name: "A",
  siteRules: true,
  settings: [{ setting: size, control: { type: "number", label: "Size" } }],
});
const all = [a, fakeFeature("b")];

test("says what is lost and resets only the chosen feature", async () => {
  const { local } = fakeBrowser().browser.storage;
  await local.set({
    "core.schemaVersion": 0,
    "enabled:a": true,
    "enabled:b": true,
    "a.size": 5,
    "a.siteRules": { "example.com": "block" },
  });
  const { changes, lost } = planReset([a], local.data);
  expect(lost).toEqual(["A is switched off", "A: Size: your choice", "A: Site rules: 1 in total"]);

  await writeSettings(all, changes, { reason: "reset" });
  expect(await getSetting(size)).toBe(1);
  expect(local.data["enabled:b"]).toBe(true);
  expect(local.data).not.toHaveProperty("enabled:a");
  expect(planReset([a], local.data).lost).toEqual([]);
});
