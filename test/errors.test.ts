import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { clearErrors, readErrors, reportError } from "../src/core/errors";
import { setEnabled } from "../src/core/state";
import { fakeBrowser, fakeFeature } from "./fake-browser";

beforeEach(() => {
  fakeBrowser();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

test("keeps feature, time and error name, but no message or URL", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1000);
  const error = new TypeError("secret text of https://example.com/private?token=1");
  await reportError("a", "load https://example.com/private", error);
  const odd = Object.assign(new Error(), { name: "https://example.com/" });
  await reportError("a", "x".repeat(500), odd);
  expect(await readErrors()).toEqual([
    { feature: "a", time: 1000, name: "TypeError", action: "load <url>" },
    { feature: "a", time: 1000, name: "Error", action: "x".repeat(80) },
  ]);
  await clearErrors();
  expect(await readErrors()).toEqual([]);
});

test("keeps only the newest 50, also when reported at once", async () => {
  await Promise.all(Array.from({ length: 60 }, (_, i) => reportError("a", `n${i}`, null)));
  const actions = (await readErrors()).map((e) => e.action);
  expect([actions.length, actions[0], actions[49]]).toEqual([50, "n10", "n59"]);
});

test("records features that fail", async () => {
  await setEnabled("bad", true);
  boot([
    fakeFeature("bad", {
      start: () => {
        throw new RangeError("boom");
      },
    }),
  ]);
  await vi.waitFor(async () =>
    expect(await readErrors()).toMatchObject([
      { feature: "bad", action: "start", name: "RangeError" },
    ]),
  );
});

test("a write that is still pending does not bring cleared errors back", async () => {
  const pending = reportError("a", "start", null);
  await clearErrors();
  await pending;
  expect(await readErrors()).toEqual([]);
});
