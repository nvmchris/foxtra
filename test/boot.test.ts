import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import type { Feature } from "../src/core/feature";
import { setEnabled } from "../src/core/state";
import { fakeBrowser } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
beforeEach(() => {
  fake = fakeBrowser();
});

function slowFeature() {
  const calls: string[] = [];
  const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
  const feature: Feature = {
    id: "slow",
    async start() {
      await pause();
      calls.push("start");
    },
    async stop() {
      await pause();
      calls.push("stop");
    },
  };
  return { feature, calls };
}

test("a settings change starts and stops the feature right away", async () => {
  const { feature, calls } = slowFeature();
  const runtime = boot([feature]);
  await runtime.settled();
  expect(calls).toEqual([]);

  await setEnabled("slow", true);
  await vi.waitFor(() => expect(calls).toEqual(["start"]));
  await setEnabled("slow", false);
  await vi.waitFor(() => expect(calls).toEqual(["start", "stop"]));
});

test.each([
  [true, 5],
  [false, 6],
])("fast repeated toggling ends in the correct state (%s)", async (final, times) => {
  const { feature, calls } = slowFeature();
  const runtime = boot([feature]);
  await setEnabled("slow", true);
  await vi.waitFor(() => expect(calls).toEqual(["start"]));
  for (let i = 0; i < times; i++) await setEnabled("slow", i % 2 === 0);
  await vi.waitFor(async () => {
    await runtime.settled();
    expect(runtime.isRunning("slow")).toBe(final);
  });
  expect(calls.at(-1)).toBe(final ? "start" : "stop");
  // Never two starts or two stops in a row.
  expect(calls.every((call, i) => call === (i % 2 ? "stop" : "start"))).toBe(true);
});

test("a hanging feature does not block the others", async () => {
  const start = vi.fn();
  boot([
    { id: "hangs", start: () => new Promise<void>(() => {}), stop: () => {} },
    { id: "other", start, stop: () => {} },
  ]);
  await setEnabled("hangs", true);
  await setEnabled("other", true);
  await vi.waitFor(() => expect(start).toHaveBeenCalled());
});

test("starts stored features after a restart", async () => {
  await fake.browser.storage.local.set({ "enabled:slow": true });
  fake.restart();
  const { feature, calls } = slowFeature();
  await boot([feature]).settled();
  expect(calls).toEqual(["start"]);
});
