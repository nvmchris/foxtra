import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { on } from "../src/core/feature";
import { createRuntime } from "../src/core/runtime";
import { FakeEvent, fakeFeature } from "./fake-browser";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("a feature whose start hangs can still be switched off", async () => {
  const event = new FakeEvent();
  const stop = vi.fn();
  let finish = () => {};
  const start = () => new Promise<void>((resolve) => (finish = resolve));
  const runtime = createRuntime([
    fakeFeature("a", { listeners: [on(() => event, vi.fn())], start, stop }),
  ]);
  runtime.apply(new Set(["a"]));
  await vi.advanceTimersByTimeAsync(0); // Now inside `start`.
  runtime.apply(new Set());
  const settled = vi.fn();
  runtime.settled().then(settled);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(settled).toHaveBeenCalled();
  expect([event.listeners.size, stop.mock.calls.length]).toEqual([0, 1]);

  // If it finishes after all, what it did is undone again.
  finish();
  await vi.advanceTimersByTimeAsync(0);
  expect(stop).toHaveBeenCalledTimes(2);
});

test("a hanging stop does not block the next start", async () => {
  const start = vi.fn();
  const runtime = createRuntime([
    fakeFeature("a", { start, stop: () => new Promise<void>(() => {}) }),
  ]);
  for (const ids of [["a"], [], ["a"]]) {
    runtime.apply(new Set(ids));
    await vi.advanceTimersByTimeAsync(0);
  }
  await vi.advanceTimersByTimeAsync(10_000);
  expect(runtime.isRunning("a")).toBe(true);
  expect(start).toHaveBeenCalledTimes(2);
});

test("a listener that cannot be removed does not keep the others", async () => {
  const stuck = {
    addListener: () => {},
    removeListener: () => {
      throw new Error("gone");
    },
  };
  const event = new FakeEvent();
  const runtime = createRuntime([
    fakeFeature("a", { listeners: [on(() => stuck, vi.fn()), on(() => event, vi.fn())] }),
  ]);
  runtime.apply(new Set());
  await runtime.settled();
  expect(event.listeners.size).toBe(0);
});

test("a start that finishes during a retry does not undo the retry", async () => {
  const finish: (() => void)[] = [];
  const start = () => new Promise<void>((resolve) => finish.push(resolve));
  const stop = vi.fn();
  const runtime = createRuntime([fakeFeature("a", { start, stop })]);
  runtime.apply(new Set(["a"]));
  await vi.advanceTimersByTimeAsync(10_000);
  runtime.apply(new Set(["a"])); // The retry.
  await vi.advanceTimersByTimeAsync(0);
  finish[0]();
  await vi.advanceTimersByTimeAsync(0);
  finish[1]();
  await vi.advanceTimersByTimeAsync(0);
  expect([runtime.isRunning("a"), stop.mock.calls.length]).toEqual([true, 1]);
});

test("a start that finishes late is cleaned up like a stop", async () => {
  let finish = () => {};
  const start = () => new Promise<void>((resolve) => (finish = resolve));
  const remember = vi.fn();
  const runtime = createRuntime([fakeFeature("a", { start })], remember);
  runtime.apply(new Set(["a"]));
  await vi.advanceTimersByTimeAsync(10_000);
  remember.mockClear();
  // It may have registered scripts or alarms just now: those are cleared again.
  finish();
  await vi.advanceTimersByTimeAsync(0);
  expect(remember.mock.calls).toEqual([["a", false]]);
});
