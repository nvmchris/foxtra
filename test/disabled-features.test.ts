import { expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import type { Feature } from "../src/core/feature";
import { features } from "../src/core/features";
import { FakeEvent, fakeBrowser, fakeFeature } from "./fake-browser";

/**
 * Wraps `target` so that `seen` hears of every function call. What the fake does not have
 * is made up, so that no listener is skipped for lack of an event.
 */
function record(target: object, seen: (path: string) => void, events: Map<string, FakeEvent>) {
  const made = new WeakMap<object, unknown>();
  const wrap = (value: object, path: string): unknown => {
    if (value instanceof FakeEvent) events.set(path, value);
    if (value instanceof Map || value instanceof Set || Array.isArray(value)) return value;
    if (!made.has(value)) {
      made.set(
        value,
        new Proxy(value as Record<string, unknown>, {
          get(object, key) {
            if (typeof key !== "string" || key === "then") return Reflect.get(object, key);
            object[key] ??= /^on[A-Z]/.test(key) ? new FakeEvent() : async () => undefined;
            const child = object[key];
            if (typeof child !== "function" && (typeof child !== "object" || !child)) return child;
            return wrap(child, path ? `${path}.${key}` : key);
          },
          apply(fn, self, args) {
            seen(path);
            return Reflect.apply(fn as unknown as () => unknown, self, args);
          },
        }),
      );
    }
    return made.get(value);
  };
  return wrap(target, "");
}

/** Boots with nothing enabled: what was called, and which events still have listeners. */
async function bootDisabled(list: Feature[]) {
  const { browser } = fakeBrowser();
  const calls: string[] = [];
  const events = new Map<string, FakeEvent>();
  vi.stubGlobal(
    "browser",
    record(browser, (path) => calls.push(path), events),
  );
  await boot(list).settled();
  // Sync runs beside the queue that `settled` waits for.
  await new Promise((resolve) => setTimeout(resolve));
  return {
    // Adding and removing is judged by what is left.
    calls: calls.filter((path) => !/\.(add|remove)Listener$/.test(path)).sort(),
    listeners: Object.fromEntries(
      [...events]
        .filter(([, event]) => event.listeners.size)
        .map(([path, event]) => [path, event.listeners.size])
        .sort(),
    ),
  };
}

/** The same features without code: what the core does for them anyway. */
const inert = (list: Feature[]) =>
  list.map((feature) => ({
    ...feature,
    listeners: undefined,
    messages: undefined,
    start: () => {},
    stop: () => {},
  }));

test("importing the registry touches no browser API", async () => {
  const used: string[] = [];
  vi.resetModules();
  vi.stubGlobal("browser", new Proxy({}, { get: (_, key) => void used.push(String(key)) }));
  const registry = await import("../src/registry");
  expect(Object.keys(registry)).toHaveLength(features.length);
  expect(used).toEqual([]);
  vi.unstubAllGlobals();
});

test("a disabled feature runs no code, calls nothing and keeps no listener", async () => {
  const spied = features.map((feature) => ({
    ...feature,
    start: vi.fn(),
    stop: vi.fn(),
    listeners: feature.listeners?.map((l) => ({ ...l, handler: vi.fn(l.handler) })),
  }));
  const result = await bootDisabled(spied);
  expect(result).toEqual(await bootDisabled(inert(features)));
  for (const feature of spied) {
    expect(feature.start, feature.id).not.toHaveBeenCalled();
    expect(feature.stop, feature.id).not.toHaveBeenCalled();
    for (const l of feature.listeners ?? []) expect(l.handler).not.toHaveBeenCalled();
  }
  // Nothing was running, so there is nothing to write down.
  expect(result.calls).not.toContain("storage.session.set");
});

test("the check catches a call and a listener left behind", async () => {
  const leaky = fakeFeature("leaky", {
    listeners: [
      {
        handler: () => {},
        attach(wrapped) {
          browser.tabs.query({});
          browser.tabs.onRemoved.addListener(wrapped);
          return undefined; // No remover: the listener stays.
        },
      },
    ],
  });
  const clean = await bootDisabled(inert([leaky]));
  const result = await bootDisabled([leaky]);
  expect(result.calls).toContain("tabs.query");
  expect(clean.calls).not.toContain("tabs.query");
  expect(result.listeners["tabs.onRemoved"]).toBe(1);
  expect(clean.listeners["tabs.onRemoved"]).toBeUndefined();
});
