import { expect, test } from "vitest";
import { isAllowed, isSiteRules, normalizeDomain, type SiteRules } from "../src/core/site-rules";

test.each([
  ["Example.COM", "example.com"],
  [" https://www.example.com:8080/path?q=1 ", "www.example.com"],
  ["*.example.com", "example.com"],
  ["example.com.", "example.com"],
  ["bücher.example", "xn--bcher-kva.example"],
  ["localhost", "localhost"],
  ["192.168.0.1", "192.168.0.1"],
  ["[::1]", "[::1]"],
])("normalizes %s", (input, host) => {
  expect(normalizeDomain(input)).toBe(host);
});

test.each([
  "",
  "   ",
  "two words",
  "a..b",
  ".com",
  "*",
  "ex*ple.com",
  "user@example.com",
  "file:///tmp/x",
  "about:config",
  "http://",
])("rejects %j", (input) => {
  expect(normalizeDomain(input)).toBeUndefined();
});

test("applies to subdomains, and the most specific rule wins", () => {
  const rules: SiteRules = { "example.com": "block", "good.example.com": "allow" };
  expect(isAllowed("https://example.com/", rules)).toBe(false);
  expect(isAllowed("https://a.b.example.com/", rules)).toBe(false);
  expect(isAllowed("https://x.good.example.com/", rules)).toBe(true);
  expect(isAllowed("https://notexample.com/", rules)).toBe(true);
  expect(isAllowed("https://example.com.evil.test/", rules)).toBe(true);
});

test("falls back without a matching rule or host", () => {
  expect(isAllowed("about:blank", { "example.com": "allow" }, false)).toBe(false);
  expect(isAllowed("https://constructor/", {}, false)).toBe(false);
  expect(isAllowed("not a url", {})).toBe(true);
});

test("validates stored rules", () => {
  expect(isSiteRules({ "example.com": "allow" })).toBe(true);
  for (const bad of [null, [], "x", { "Example.com": "allow" }, { "example.com": "maybe" }]) {
    expect(isSiteRules(bad)).toBe(false);
  }
});
