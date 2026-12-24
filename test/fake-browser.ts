import { vi } from "vitest";
import type { Feature } from "../src/core/feature";

/** A browser event that tests can fire by hand. */
export class FakeEvent<A extends unknown[] = unknown[]> {
  listeners = new Set<(...args: A) => unknown>();
  addListener = (listener: (...args: A) => unknown) => {
    this.listeners.add(listener);
  };
  removeListener = (listener: (...args: A) => unknown) => {
    this.listeners.delete(listener);
  };
  /** Calls every listener and returns their results. */
  emit(...args: A) {
    return [...this.listeners].map((listener) => listener(...args));
  }
}

type Items = Record<string, unknown>;

/** In-memory `storage` area that reports changes like Firefox does. */
function fakeArea(area: string, onChanged: FakeEvent<[Items, string]>) {
  const data: Items = {};
  const notify = (changes: Items) => {
    if (Object.keys(changes).length) onChanged.emit(changes, area);
  };
  return {
    data,
    async get(keys?: string | string[] | null) {
      const wanted = keys == null ? Object.keys(data) : [keys].flat();
      return structuredClone(
        Object.fromEntries(wanted.filter((key) => key in data).map((key) => [key, data[key]])),
      );
    },
    async set(items: Items) {
      const changes: Items = {};
      for (const [key, value] of Object.entries(structuredClone(items))) {
        changes[key] = { oldValue: data[key], newValue: value };
        data[key] = value;
      }
      notify(changes);
    },
    async remove(keys: string | string[]) {
      const changes: Items = {};
      for (const key of [keys].flat()) {
        if (!(key in data)) continue;
        changes[key] = { oldValue: data[key] };
        delete data[key];
      }
      notify(changes);
    },
  };
}

/**
 * Sets the global `browser`. `restart()` drops all listeners but keeps stored data,
 * like a suspended and woken background page.
 */
export function fakeBrowser() {
  const onChanged = new FakeEvent<[Items, string]>();
  const local = fakeArea("local", onChanged);
  const browser = {
    storage: { local, onChanged },
    runtime: { onStartup: new FakeEvent<[]>() },
  };
  const restart = () => {
    onChanged.listeners.clear();
    browser.runtime.onStartup.listeners.clear();
  };
  vi.stubGlobal("browser", browser);
  return { browser, restart };
}

/** A feature that does nothing, with the given parts replaced. */
export function fakeFeature(id: string, parts: Partial<Feature> = {}): Feature {
  return {
    id,
    name: id,
    description: `The ${id} feature`,
    category: "tabs",
    start: () => {},
    stop: () => {},
    ...parts,
  };
}
