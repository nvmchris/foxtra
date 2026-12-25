import { beforeEach, expect, test } from "vitest";
import { boot } from "../src/core/boot";
import { enableFeature } from "../src/core/permissions";
import { readStatus, setEnabled } from "../src/core/state";
import { fakeBrowser, fakeFeature } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
beforeEach(() => {
  fake = fakeBrowser();
});

const a = fakeFeature("a", { name: "A" });
const b = fakeFeature("b", { name: "B", conflicts: ["a"] });
const message = (name: string, other: string) =>
  `${name} cannot be on together with ${other}. Switch ${other} off first.`;

test("refuses to enable the second one, in either direction", async () => {
  expect(await enableFeature(b, [a])).toEqual({ ok: false, reason: message("B", "A") });
  expect(await enableFeature(a, [b])).toEqual({ ok: false, reason: message("A", "B") });
  expect(fake.browser.storage.local.data).toEqual({});
});

test("runs only one if both are stored as on, and says why", async () => {
  await setEnabled("a", true);
  await setEnabled("b", true);
  const runtime = boot([a, b]);
  await runtime.settled();
  expect([runtime.isRunning("a"), runtime.isRunning("b")]).toEqual([true, false]);
  expect((await readStatus([a, b]))[1]).toMatchObject({
    enabled: true,
    active: false,
    conflict: message("B", "A"),
  });
});
