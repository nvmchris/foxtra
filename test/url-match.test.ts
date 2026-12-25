import { describe, expect, test } from "vitest";
import { compileRule, globMatch, isValidRule } from "../src/shared/url-match";

const matches = (rule: string, url: string | undefined) => compileRule(rule)(url);

describe("domain rules", () => {
  test("match the domain and its subdomains, not a longer name that ends the same way", () => {
    expect(matches("example.com", "https://example.com/")).toBe(true);
    expect(matches("example.com", "https://www.example.com/a?b=c")).toBe(true);
    expect(matches("example.com", "https://evil-example.com/")).toBe(false);
    expect(matches("example.com", "https://example.com.evil.org/")).toBe(false);
  });

  test("never match restricted or non-web URLs", () => {
    expect(matches("example.com", "about:blank")).toBe(false);
    expect(matches("example.com", "file:///example.com/x")).toBe(false);
    expect(matches("example.com", "")).toBe(false);
    expect(matches("example.com", undefined)).toBe(false);
  });
});

describe("URL pattern rules", () => {
  test("* matches any run of characters, including slashes", () => {
    expect(matches("*.example.com/docs/*", "https://a.example.com/docs/x/y")).toBe(true);
    expect(matches("*.example.com/docs/*", "https://example.com/docs/")).toBe(false);
    expect(matches("example.com/*", "https://example.com/")).toBe(true);
    expect(matches("example.com/a*c", "https://example.com/abbc")).toBe(true);
    expect(matches("example.com/a*c", "https://example.com/ab")).toBe(false);
  });

  test("the scheme is not part of the pattern and the path is compared", () => {
    expect(matches("example.com/docs", "http://example.com/docs")).toBe(true);
    expect(matches("example.com/docs", "https://example.com/docs/more")).toBe(false);
  });
});

describe("globMatch", () => {
  test("handles empty pieces and overlaps without backtracking", () => {
    expect(globMatch("*", "")).toBe(true);
    expect(globMatch("a*a", "a")).toBe(false);
    expect(globMatch("a*a", "aa")).toBe(true);
    expect(globMatch("*a*a*a*b", `${"a".repeat(5000)}`)).toBe(false);
  });
});

describe("isValidRule", () => {
  test.each([
    "example.com",
    "sub.example.co.uk",
    "*.example.com/*",
    "example.com/docs/*",
    "localhost:8080/*",
  ])("accepts %s", (rule) => expect(isValidRule(rule)).toBe(true));

  test.each([
    "",
    " example.com",
    "Example.com",
    "*.example.com",
    "https://example.com",
    "example.com/a b",
    "example.com:8080",
    "example.com/(a|b)+",
    "x".repeat(201),
    42,
    undefined,
  ])("rejects %j", (rule) => expect(isValidRule(rule)).toBe(false));
});
