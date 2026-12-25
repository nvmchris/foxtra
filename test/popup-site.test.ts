import { expect, test } from "vitest";
import { isAllowed } from "../src/core/site-rules";
import { siteOf, withRule } from "../src/popup/site";
import manifest from "../static/manifest.json";

test("shows the domain of a normal page", () => {
  expect(siteOf("https://a.b.example/x")).toEqual({ kind: "site", domain: "a.b.example" });
});

test("restricted pages come with a reason", () => {
  for (const url of [
    "about:addons",
    "about:",
    "moz-extension://abc/popup/popup.html",
    "file:///tmp/x.html",
    "https://addons.mozilla.org/en-US/firefox/",
    "https://support.mozilla.org/",
  ]) {
    const info = siteOf(url);
    expect(info.kind, url).toBe("restricted");
    expect(info.kind === "restricted" && info.reason.length > 0, url).toBe(true);
  }
});

test("a missing address is explained, without asking for anything", () => {
  for (const url of [undefined, ""]) {
    expect(siteOf(url)).toEqual({
      kind: "restricted",
      reason: "Firefox does not show extensions the address of this page.",
    });
  }
});

test("the restricted hosts of Firefox match exactly, not by suffix", () => {
  for (const host of ["sync.services.mozilla.com", "install.mozilla.org"]) {
    expect(siteOf(`https://${host}/`).kind, host).toBe("restricted");
  }
  expect(siteOf("https://sub.addons.mozilla.org/")).toEqual({
    kind: "site",
    domain: "sub.addons.mozilla.org",
  });
});

test("a toggle round-trips through the site rules", () => {
  const off = withRule({}, "example.com", false);
  expect(isAllowed("https://a.example.com/", off)).toBe(false);
  const on = withRule(off, "example.com", true);
  expect(isAllowed("https://a.example.com/", on)).toBe(true);
  expect(on).toEqual({});
});

test("the address comes from activeTab, so the tabs permission is not required", () => {
  expect(manifest.permissions).toContain("activeTab");
  expect(manifest.permissions).not.toContain("tabs"); // Optional, for other features.
});
