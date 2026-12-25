import { describe, expect, test } from "vitest";
import {
  type ProtectionState,
  type ProtectionTab,
  protectionFor,
  splitByProtection,
} from "../src/shared/tab-protection";

const none: ProtectionState = { locked: new Set(), unsavedForms: new Set() };

function tab(overrides: Partial<ProtectionTab> = {}): ProtectionTab {
  return {
    id: 1,
    url: "https://example.com/",
    active: false,
    pinned: false,
    audible: false,
    discarded: false,
    ...overrides,
  };
}

describe("protectionFor", () => {
  test("a plain background web tab may be closed and unloaded", () => {
    expect(protectionFor(tab(), "close", "auto", none)).toEqual({ verdict: "allow" });
    expect(protectionFor(tab(), "unload", "auto", none)).toEqual({ verdict: "allow" });
  });

  test("the active tab is never allowed, even when explicitly picked", () => {
    const t = tab({ active: true });
    expect(protectionFor(t, "unload", "explicit", none)).toEqual({
      verdict: "never",
      reasons: ["active"],
    });
    expect(protectionFor(t, "close", "explicit", none).verdict).toBe("never");
  });

  test("pinned and audible tabs are never touched automatically", () => {
    expect(protectionFor(tab({ pinned: true }), "unload", "auto", none)).toEqual({
      verdict: "never",
      reasons: ["pinned"],
    });
    expect(protectionFor(tab({ audible: true }), "close", "auto", none)).toEqual({
      verdict: "never",
      reasons: ["audible"],
    });
  });

  test("pinned and audible tabs need confirmation when the user explicitly picks them", () => {
    expect(protectionFor(tab({ pinned: true }), "unload", "explicit", none)).toEqual({
      verdict: "confirm",
      reasons: ["pinned"],
    });
    expect(protectionFor(tab({ audible: true, pinned: true }), "close", "explicit", none)).toEqual({
      verdict: "confirm",
      reasons: ["pinned", "audible"],
    });
  });

  test("locked tabs are never closed, but locks do not block unloading", () => {
    const state = { ...none, locked: new Set([1]) };
    expect(protectionFor(tab(), "close", "explicit", state)).toEqual({
      verdict: "never",
      reasons: ["locked"],
    });
    expect(protectionFor(tab(), "unload", "auto", state)).toEqual({ verdict: "allow" });
  });

  test("tabs with unsaved form input are never closed or unloaded, even when explicit", () => {
    const state = { ...none, unsavedForms: new Set([1]) };
    expect(protectionFor(tab(), "unload", "explicit", state)).toEqual({
      verdict: "never",
      reasons: ["unsaved-form"],
    });
    expect(protectionFor(tab(), "close", "explicit", state).verdict).toBe("never");
  });

  test("an already unloaded tab is skipped for unloading but may still be closed", () => {
    const t = tab({ discarded: true });
    expect(protectionFor(t, "unload", "auto", none)).toEqual({
      verdict: "never",
      reasons: ["unloaded"],
    });
    expect(protectionFor(t, "close", "auto", none)).toEqual({ verdict: "allow" });
  });

  test("non-web pages and tabs without a usable url are restricted", () => {
    for (const url of [
      "about:addons",
      "moz-extension://abc/page.html",
      "file:///tmp/a",
      "javascript:0",
      "not a url",
      "",
      undefined,
    ]) {
      expect(protectionFor(tab({ url }), "close", "explicit", none)).toEqual({
        verdict: "never",
        reasons: ["restricted"],
      });
    }
  });

  test("http pages are web pages", () => {
    expect(
      protectionFor(tab({ url: "http://example.org/x#y" }), "unload", "auto", none).verdict,
    ).toBe("allow");
  });

  test("a tab without an id cannot be acted on", () => {
    expect(protectionFor(tab({ id: undefined }), "close", "explicit", none)).toEqual({
      verdict: "never",
      reasons: ["restricted"],
    });
  });

  test("reports every reason that applies", () => {
    const state = { locked: new Set([1]), unsavedForms: new Set([1]) };
    const result = protectionFor(
      tab({ pinned: true, audible: true, discarded: true }),
      "close",
      "auto",
      state,
    );
    expect(result).toEqual({
      verdict: "never",
      reasons: ["locked", "unsaved-form", "pinned", "audible"],
    });
  });

  test("does not mutate its inputs", () => {
    const t = tab({ pinned: true });
    const state = { locked: new Set([1]), unsavedForms: new Set<number>() };
    const snapshot = JSON.stringify({ t, locked: [...state.locked] });
    protectionFor(t, "close", "explicit", state);
    expect(JSON.stringify({ t, locked: [...state.locked] })).toBe(snapshot);
  });
});

describe("splitByProtection", () => {
  test("empty input gives empty buckets", () => {
    expect(splitByProtection([], "unload", "auto", none)).toEqual({
      allowed: [],
      confirm: [],
      protected: [],
    });
  });

  test("auto splits allowed from protected, with reasons", () => {
    const plain = tab({ id: 1 });
    const pinned = tab({ id: 2, pinned: true });
    const active = tab({ id: 3, active: true });
    const result = splitByProtection([plain, pinned, active], "unload", "auto", none);
    expect(result.allowed).toEqual([plain]);
    expect(result.confirm).toEqual([]);
    expect(result.protected).toEqual([
      { tab: pinned, reasons: ["pinned"] },
      { tab: active, reasons: ["active"] },
    ]);
  });

  test("explicit moves pinned and audible tabs to confirm, not protected", () => {
    const pinned = tab({ id: 2, pinned: true });
    const audible = tab({ id: 4, audible: true });
    const form = tab({ id: 5 });
    const state = { ...none, unsavedForms: new Set([5]) };
    const result = splitByProtection([pinned, audible, form], "unload", "explicit", state);
    expect(result.allowed).toEqual([]);
    expect(result.confirm).toEqual([
      { tab: pinned, reasons: ["pinned"] },
      { tab: audible, reasons: ["audible"] },
    ]);
    expect(result.protected).toEqual([{ tab: form, reasons: ["unsaved-form"] }]);
  });

  test("keeps the input order and does not mutate the input array", () => {
    const tabs = [tab({ id: 9 }), tab({ id: 3 }), tab({ id: 7 })];
    const copy = [...tabs];
    const result = splitByProtection(tabs, "close", "auto", none);
    expect(result.allowed.map((t) => t.id)).toEqual([9, 3, 7]);
    expect(tabs).toEqual(copy);
  });
});
