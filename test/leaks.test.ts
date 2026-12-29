import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import type { Feature } from "../src/core/feature";
import { needsOf } from "../src/core/permissions";
import { setEnabled } from "../src/core/state";
import * as registry from "../src/registry";
import { FakeEvent, fakeBrowser } from "./fake-browser";

/** Toggles every feature many times and checks that nothing piles up in the browser. */
const TIMES = 100;

const features = Object.values(registry) as Feature[];

/** APIs the code under test used but the fake lacks. */
let unknown: string[];

/** Fails on every name the fake does not have. Recorded too, since the core swallows errors. */
function strict<T extends object>(target: T, path: string): T {
  return new Proxy(target, {
    get(object, key) {
      if (typeof key === "symbol") return Reflect.get(object, key);
      if (!(key in object)) {
        unknown.push(`${path}.${key}`);
        throw new Error(`Unknown API: ${path}.${key}`);
      }
      const value = Reflect.get(object, key);
      const namespace = value !== null && typeof value === "object";
      return namespace && !(value instanceof Map || value instanceof Set || Array.isArray(value))
        ? strict(value, `${path}.${key}`)
        : value;
    },
  });
}

/** DOM listeners of the open page that content scripts run in, one entry per added listener. */
const dom = new Set<string>();
let injections: number;

function fakePage() {
  const ids = new Map<unknown, number>();
  const entry = (type: string, listener: unknown) => {
    if (!ids.has(listener)) ids.set(listener, ids.size);
    return `${type} ${ids.get(listener)}`;
  };
  const target = {
    addEventListener: (type: string, listener: unknown) => dom.add(entry(type, listener)),
    removeEventListener: (type: string, listener: unknown) => dom.delete(entry(type, listener)),
  };
  vi.stubGlobal("window", target);
  vi.stubGlobal("document", {
    ...target,
    readyState: "complete",
    activeElement: null,
    querySelectorAll: () => [],
  });
  vi.stubGlobal("foxtraFormGuard", undefined);
}

function setup() {
  const { browser } = fakeBrowser();
  const event = () => new FakeEvent();
  Object.assign(browser.tabs, {
    onRemoved: event(),
    onActivated: event(),
    onAttached: event(),
    onDetached: event(),
    onMoved: event(),
    update: async () => {},
    get: async (id: number) => {
      const tab = browser.tabs.rows.find((t) => t.id === id);
      if (!tab) throw new Error(`Invalid tab ID: ${id}`);
      return structuredClone(tab);
    },
    /** Reaches the content scripts, which listen on `runtime.onMessage`. */
    sendMessage: async (_tabId: number, message: unknown) => {
      browser.runtime.onMessage.emit(message, {});
    },
  });
  Object.assign(browser, {
    commands: { onCommand: event() },
    notifications: { onClicked: event(), create: async () => "", clear: async () => true },
    tabGroups: { onCreated: event(), onMoved: event(), onRemoved: event(), onUpdated: event() },
  });
  /** Runs a content script in the fake page. Each injection evaluates it again. */
  browser.scripting.executeScript.mockImplementation(async () => {
    vi.resetModules();
    await import("../src/features/tab-form-guard.content");
    injections++;
    return [];
  });
  vi.stubGlobal("browser", strict(browser, "browser"));
  return browser;
}

/** Everything that can keep a feature's work alive. */
function retained(browser: ReturnType<typeof setup>) {
  const listeners: Record<string, number> = {};
  const count = (object: object, path: string) => {
    for (const [key, value] of Object.entries(object)) {
      if (value instanceof FakeEvent) listeners[`${path}${key}`] = value.listeners.size;
      else if (value && typeof value === "object") count(value, `${path}${key}.`);
    }
  };
  count(browser, "");
  return {
    listeners,
    timers: vi.getTimerCount(),
    alarms: [...browser.alarms.all.keys()],
    scripts: [...browser.scripting.scripts.keys()],
    menus: [...browser.menus.items.keys()],
    dom: dom.size,
  };
}

/** Keys only, so that a value that grows (a log, a list of ids) is caught by its size. */
function stored({ storage }: ReturnType<typeof setup>) {
  const size = (data: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(data).map(([k, v]) => [k, JSON.stringify(v).length]));
  return [size(storage.local.data), size(storage.session.data)];
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error");
  unknown = [];
  dom.clear();
  injections = 0;
  fakePage();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test.each(features)(`$id leaves nothing behind after ${TIMES} toggles`, async (feature) => {
  const browser = setup();
  const { permissions, origins } = needsOf(feature);
  for (const name of [...permissions, ...origins]) browser.permissions.granted.add(name);
  const runtime = boot([feature]);
  const toggle = async (on: boolean) => {
    await setEnabled(feature.id, on);
    await runtime.settled();
    await vi.dynamicImportSettled();
    expect(runtime.isRunning(feature.id)).toBe(on);
  };
  await runtime.settled();
  const start = retained(browser);

  await toggle(true);
  await toggle(false);
  const afterOne = stored(browser);
  for (let i = 1; i < TIMES; i++) {
    await toggle(true);
    await toggle(false);
  }

  if (feature.id === "tab-form-guard") expect(injections).toBe(TIMES);
  expect(retained(browser)).toEqual(start);
  expect(stored(browser)).toEqual(afterOne);
  expect(unknown).toEqual([]);
  expect(console.error).not.toHaveBeenCalled();
});
