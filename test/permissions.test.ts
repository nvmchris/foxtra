import { beforeEach, expect, test, vi } from "vitest";
import { enableFeature } from "../src/core/permissions";
import { fakeBrowser, fakeFeature } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
beforeEach(() => {
  fake = fakeBrowser();
});

const feature = fakeFeature("a", { name: "A", permissions: ["tabs"], origins: ["<all_urls>"] });

test("requests before anything is awaited, then switches on", async () => {
  const request = vi.spyOn(fake.browser.permissions, "request");
  const result = enableFeature(feature, []);
  // Synchronous: still inside the user's click.
  expect(request).toHaveBeenCalledWith({ permissions: ["tabs"], origins: ["<all_urls>"] });
  expect(await result).toEqual({ ok: true });
  expect(fake.browser.storage.local.data).toEqual({ "enabled:a": true });
});

test("declining keeps the feature off and explains why", async () => {
  fake.browser.permissions.answer = false;
  expect(await enableFeature(feature, [])).toEqual({
    ok: false,
    reason:
      'A stays off. It needs the "tabs" permission, access to <all_urls>, which was not allowed.',
  });
  expect(fake.browser.storage.local.data).toEqual({});
});

test("explains a request that Firefox rejects", async () => {
  vi.spyOn(fake.browser.permissions, "request").mockRejectedValue(new Error("no user gesture"));
  const result = await enableFeature(feature, []);
  expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("no user gesture") });
});

test("does not ask when nothing is needed", async () => {
  const request = vi.spyOn(fake.browser.permissions, "request");
  await enableFeature(fakeFeature("b"), []);
  expect(request).not.toHaveBeenCalled();
  expect(fake.browser.storage.local.data).toEqual({ "enabled:b": true });
});
