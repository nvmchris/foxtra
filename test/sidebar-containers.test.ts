import { afterEach, expect, test, vi } from "vitest";
import { type Containers, toContainers, watchContainers } from "../src/sidebar/containers";
import { FakeEvent } from "./fake-browser";

const work = {
  cookieStoreId: "firefox-container-1",
  name: "Work",
  color: "blue",
  colorCode: "#37adff",
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  vi.unstubAllGlobals();
});

test("toContainers maps each cookieStoreId to its name and color", () => {
  const containers = toContainers([work]);
  expect(containers.get("firefox-container-1")).toEqual({ name: "Work", color: "#37adff" });
});

test("the default store and unknown stores have no container", () => {
  const containers = toContainers([work]);
  expect(containers.get("firefox-default")).toBeUndefined();
  expect(containers.get("firefox-container-9")).toBeUndefined();
});

test("watchContainers reports the list, reads again on change, and stops cleanly", async () => {
  const updated = new FakeEvent<[]>();
  const removed = new FakeEvent<[]>();
  let list: (typeof work)[] = [work];
  const query = vi.fn(async () => list);
  vi.stubGlobal("browser", {
    contextualIdentities: { query, onUpdated: updated, onRemoved: removed },
  });
  vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });

  const seen: Containers[] = [];
  const stop = watchContainers((containers) => seen.push(containers));
  await flush();
  expect(seen.at(-1)?.get("firefox-container-1")?.name).toBe("Work");

  list = [];
  updated.emit();
  await flush();
  expect(seen.at(-1)?.size).toBe(0);

  query.mockRejectedValueOnce(new Error("containers are off"));
  removed.emit();
  await flush();
  expect(seen.at(-1)?.size).toBe(0);

  stop();
  const count = seen.length;
  list = [work];
  updated.emit();
  await flush();
  expect(seen.length).toBe(count);
  expect(updated.listeners.size).toBe(0);
  expect(removed.listeners.size).toBe(0);
});

test("with no contextualIdentities namespace (containers off) it reports an empty list", async () => {
  vi.stubGlobal("browser", {});
  vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  const seen: Containers[] = [];
  const stop = watchContainers((containers) => seen.push(containers));
  await flush();
  expect(seen.at(-1)?.size).toBe(0);
  stop();
});
