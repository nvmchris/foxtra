import { describe, expect, test } from "vitest";
import { validateValue } from "../src/options/validate";

describe("switch", () => {
  const control = { type: "switch", label: "On" } as const;
  test("accepts booleans only", () => {
    expect(validateValue(control, true)).toEqual({ ok: true, value: true });
    expect(validateValue(control, false)).toEqual({ ok: true, value: false });
    expect(validateValue(control, "true")).toEqual({ ok: false, message: "Choose on or off." });
  });
});

describe("number", () => {
  const control = { type: "number", label: "Maximum tabs", min: 1, max: 50 } as const;
  test("accepts numbers inside the bounds, including the bounds", () => {
    expect(validateValue(control, "1")).toEqual({ ok: true, value: 1 });
    expect(validateValue(control, " 50 ")).toEqual({ ok: true, value: 50 });
  });
  test("rejects values outside the bounds with the range in the message", () => {
    for (const raw of ["0", "51", "-3"]) {
      expect(validateValue(control, raw)).toEqual({
        ok: false,
        message: "Enter a number from 1 to 50.",
      });
    }
  });
  test("rejects empty and non-numeric input", () => {
    for (const raw of ["", "  ", "abc", "Infinity"]) {
      expect(validateValue(control, raw).ok).toBe(false);
    }
  });
  test("names only the bound that exists", () => {
    const atLeast = validateValue({ type: "number", label: "x", min: 2 }, "1");
    expect(atLeast).toEqual({ ok: false, message: "Enter a number of at least 2." });
    const atMost = validateValue({ type: "number", label: "x", max: 9 }, "10");
    expect(atMost).toEqual({ ok: false, message: "Enter a number of at most 9." });
    expect(validateValue({ type: "number", label: "x" }, "1e3")).toEqual({ ok: true, value: 1000 });
  });
});

describe("select", () => {
  // Shape of the three-position setting: a choice between next, end and start.
  const control = { type: "select", label: "Position", options: ["next", "end", "start"] } as const;
  test("accepts one of the options", () => {
    expect(validateValue(control, "end")).toEqual({ ok: true, value: "end" });
  });
  test("rejects a value that is not in the options", () => {
    expect(validateValue(control, "middle")).toEqual({
      ok: false,
      message: "Choose one of the listed options.",
    });
    expect(validateValue(control, "")).toMatchObject({ ok: false });
  });
});

describe("text", () => {
  test("trims the value", () => {
    expect(validateValue({ type: "text", label: "x" }, "  hi  ")).toEqual({
      ok: true,
      value: "hi",
    });
  });
  test("checks the whole value against the pattern", () => {
    const control = { type: "text", label: "x", pattern: "[a-z]+" } as const;
    expect(validateValue(control, "abc")).toEqual({ ok: true, value: "abc" });
    expect(validateValue(control, "abc1")).toMatchObject({ ok: false });
    expect(validateValue(control, "ab c")).toMatchObject({ ok: false });
  });
  test("rejects non-string input", () => {
    expect(validateValue({ type: "text", label: "x" }, 5)).toMatchObject({ ok: false });
  });
});

describe("list", () => {
  const control = { type: "list", label: "Sites" } as const;
  test("keeps one item per line, trimmed, and drops empty lines", () => {
    expect(validateValue(control, " a.com \r\n\n  \n b.org\n")).toEqual({
      ok: true,
      value: ["a.com", "b.org"],
    });
    expect(validateValue(control, "")).toEqual({ ok: true, value: [] });
  });
  test("rejects duplicates", () => {
    expect(validateValue(control, "a.com\nb.org\na.com")).toEqual({
      ok: false,
      message: '"a.com" is listed more than once.',
    });
  });
  test("checks each item against the pattern", () => {
    const pattern = "[a-z.]+";
    expect(validateValue({ type: "list", label: "x", pattern }, "a.com\nb.org")).toMatchObject({
      ok: true,
    });
    expect(validateValue({ type: "list", label: "x", pattern }, "a.com\nB2")).toEqual({
      ok: false,
      message: '"B2" does not match the expected format.',
    });
  });
});
