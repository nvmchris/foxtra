import { describe, expect, test } from "vitest";
import type { Feature } from "../src/core/feature";
import { features } from "../src/core/features";
import {
  explainHost,
  explainPermission,
  missingExplanations,
} from "../src/options/permission-text";
import { statusFor, stopWarning } from "../src/options/permissions-view";

const fakeFeature = (permissions: Feature["permissions"]): Feature => ({
  id: "fake",
  name: "Fake",
  description: "",
  category: "tabs",
  permissions,
  start() {},
  stop() {},
});

describe("permission explanations", () => {
  test("every planned permission has a plain explanation", () => {
    for (const key of [
      "tabs",
      "tabGroups",
      "sessions",
      "menus.overrideContext",
      "notifications",
      "scripting",
    ]) {
      const text = explainPermission(key);
      expect(text?.title, key).toBeTruthy();
      expect(text?.explanation, key).toBeTruthy();
    }
  });

  test("every permission of every feature has an explanation", () => {
    for (const feature of features) {
      expect(missingExplanations(feature), feature.id).toEqual([]);
    }
  });

  test("a permission without an explanation is reported", () => {
    expect(missingExplanations(fakeFeature(["downloads"]))).toEqual(["downloads"]);
    expect(missingExplanations(fakeFeature(["tabs"]))).toEqual([]);
  });

  test("host access is explained for all websites and for a site", () => {
    expect(explainHost("<all_urls>").explanation).toContain("all websites");
    expect(explainHost("https://example.org/*").explanation).toContain("https://example.org/*");
  });

  test("unknown keys have no explanation", () => {
    expect(explainPermission("toString")).toBeUndefined();
  });
});

describe("permission status", () => {
  test("granted and not granted are written as text", () => {
    expect(statusFor(true)).toBe("Granted");
    expect(statusFor(false)).toBe("Not granted");
  });

  test("a removal warns which running features would stop", () => {
    expect(stopWarning(["Tab groups", "Sessions"])).toBe(
      "Removing this stops Tab groups and Sessions.",
    );
    expect(stopWarning([])).toBe("");
  });
});
