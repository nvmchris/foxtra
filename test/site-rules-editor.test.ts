import { describe, expect, test } from "vitest";
import type { Feature } from "../src/core/feature";
import type { SiteRules } from "../src/core/site-rules";
import { siteRuleFeatures, validateDomainPattern, withoutRule } from "../src/options/site-rules";

const existing: SiteRules = { "example.com": "allow", "news.test": "block" };

describe("validateDomainPattern", () => {
  test("accepts a domain and returns it as the value to store", () => {
    expect(validateDomainPattern("docs.example.org", existing)).toEqual({
      ok: true,
      value: "docs.example.org",
    });
  });

  test("lower-cases, trims and strips a trailing dot", () => {
    expect(validateDomainPattern("  Docs.Example.ORG. ", {})).toEqual({
      ok: true,
      value: "docs.example.org",
    });
  });

  test("accepts the wildcard form and stores the bare domain", () => {
    expect(validateDomainPattern("*.example.org", {})).toEqual({ ok: true, value: "example.org" });
  });

  test("accepts an IP address", () => {
    expect(validateDomainPattern("127.0.0.1", {})).toEqual({ ok: true, value: "127.0.0.1" });
  });

  test("rejects an empty string and whitespace", () => {
    expect(validateDomainPattern("", {}).ok).toBe(false);
    expect(validateDomainPattern("   ", {}).ok).toBe(false);
  });

  test("rejects a scheme, a path, a query or a port", () => {
    for (const input of [
      "https://example.org",
      "example.org/page",
      "example.org?x=1",
      "example.org#top",
      "example.org:8080",
      "user@example.org",
    ]) {
      expect(validateDomainPattern(input, {}).ok, input).toBe(false);
    }
  });

  test("rejects inner whitespace, a bare wildcard and empty labels", () => {
    for (const input of ["exa mple.org", "*", "example..org", "*.*.org"]) {
      expect(validateDomainPattern(input, {}).ok, input).toBe(false);
    }
  });

  test("rejects a duplicate after normalization", () => {
    expect(validateDomainPattern("EXAMPLE.com.", existing)).toEqual({
      ok: false,
      reason: "This domain already has a rule.",
    });
  });

  test("keeps the rule being edited from counting as a duplicate", () => {
    expect(validateDomainPattern("Example.com", existing, "example.com")).toEqual({
      ok: true,
      value: "example.com",
    });
  });

  test("still rejects another existing rule while editing", () => {
    expect(validateDomainPattern("news.test", existing, "example.com").ok).toBe(false);
  });
});

describe("withoutRule", () => {
  test("removes one domain and keeps the others", () => {
    expect(withoutRule(existing, "example.com")).toEqual({ "news.test": "block" });
  });

  test("does not change the rules it was given", () => {
    withoutRule(existing, "example.com");
    expect(existing).toHaveProperty("example.com");
  });
});

describe("siteRuleFeatures", () => {
  test("lists only features that check site rules", () => {
    const feature = (id: string, siteRules?: true) => ({ id, siteRules }) as Feature;
    const all = [feature("a", true), feature("b")];
    expect(siteRuleFeatures(all).map((f) => f.id)).toEqual(["a"]);
  });
});
