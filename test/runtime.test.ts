import { afterEach, expect, test, vi } from "vitest";
import { type Feature, on } from "../src/core/feature";
import { createRuntime } from "../src/core/runtime";
import { FakeEvent } from "./fake-browser";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Uses a listener, an injected style and a timer, like a real feature would. */
function sample() {
  const event = new FakeEvent<[string]>();
  const seen: string[] = [];
  const styles = new Set<string>();
  let ticks = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const feature: Feature = {
    id: "sample",
    listeners: [
      on(
        () => event,
        (value: string) => {
          seen.push(value);
        },
      ),
    ],
    start() {
      styles.add("body { color: red }");
      clearInterval(timer);
      timer = setInterval(() => ticks++, 100);
    },
    stop() {
      styles.clear();
      clearInterval(timer);
    },
  };
  return { feature, event, seen, styles, ticks: () => ticks };
}

test("switching a feature off removes its listeners, styles and timers", async () => {
  vi.useFakeTimers();
  const s = sample();
  const runtime = createRuntime([s.feature]);
  runtime.apply(new Set(["sample"]));
  await runtime.settled();
  s.event.emit("a");
  vi.advanceTimersByTime(100);
  expect([s.seen, s.styles.size, s.ticks()]).toEqual([["a"], 1, 1]);

  runtime.apply(new Set());
  await runtime.settled();
  s.event.emit("b");
  vi.advanceTimersByTime(500);
  expect([s.seen, s.styles.size, s.ticks()]).toEqual([["a"], 0, 1]);
  expect(s.event.listeners.size).toBe(0);
});

test("adds listeners at once and delivers early events after start", async () => {
  const s = sample();
  const runtime = createRuntime([s.feature]);
  const [delivery] = s.event.emit("woke");
  runtime.apply(new Set(["sample"]));
  await delivery;
  expect(s.seen).toEqual(["woke"]);
  runtime.apply(new Set());
  await runtime.settled();
});

test("ignores early events of a feature that is off", async () => {
  const s = sample();
  const runtime = createRuntime([s.feature]);
  const [delivery] = s.event.emit("woke");
  runtime.apply(new Set());
  await delivery;
  expect(s.seen).toEqual([]);
});

test("one failing feature is cleaned up and does not stop the others", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const event = new FakeEvent();
  const stop = vi.fn();
  const off = vi.fn();
  const runtime = createRuntime([
    {
      id: "broken",
      listeners: [on(() => event, vi.fn())],
      start: () => {
        throw new Error("boom");
      },
      stop,
    },
    { id: "off", start: off, stop: off },
    { id: "ok", start: () => {}, stop: () => {} },
  ]);
  runtime.apply(new Set(["broken", "ok"]));
  await runtime.settled();
  expect([runtime.isRunning("broken"), runtime.isRunning("ok")]).toEqual([false, true]);
  expect(stop).toHaveBeenCalledOnce();
  expect(event.listeners.size).toBe(0);
  expect(off).not.toHaveBeenCalled();
});

test("skips listeners of an API that is not granted", () => {
  const listener = on(() => undefined, vi.fn());
  expect(listener.attach(vi.fn())).toBeUndefined();
});

test("a listener the browser rejects fails only its own feature", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const rejecting = {
    addListener: () => {
      throw new Error("bad filter");
    },
    removeListener: () => {},
  };
  const runtime = createRuntime([
    { id: "bad", listeners: [on(() => rejecting, vi.fn())], start: () => {}, stop: () => {} },
    { id: "good", start: () => {}, stop: () => {} },
  ]);
  runtime.apply(new Set(["bad", "good"]));
  await runtime.settled();
  expect([runtime.isRunning("bad"), runtime.isRunning("good")]).toEqual([false, true]);
});
