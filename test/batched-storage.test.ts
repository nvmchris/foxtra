import { beforeEach, expect, test, vi } from "vitest";
import { batchedStorage } from "../src/shared/batched-storage";
import { fakeBrowser } from "./fake-browser";

let session: ReturnType<typeof fakeBrowser>["browser"]["storage"]["session"];
beforeEach(() => {
  session = fakeBrowser().browser.storage.session;
});

const numbers = () => batchedStorage("session", "numbers", (stored) => (stored ?? []) as number[]);
const add = (store: ReturnType<typeof numbers>, n: number) => store.update((list) => list.push(n));

/** Holds back the next write until the returned function is called. */
function holdWrite() {
  const real = session.set;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const set = vi.spyOn(session, "set").mockImplementationOnce(async (items) => {
    await held;
    await real(items);
  });
  return { set, release };
}

test("a burst of changes is stored with one write", async () => {
  const set = vi.spyOn(session, "set");
  const store = numbers();
  const results = await Promise.all([1, 2, 3, 4, 5].map((n) => add(store, n)));
  expect(results).toEqual([1, 2, 3, 4, 5]);
  expect(set).toHaveBeenCalledTimes(1);
  expect(session.data.numbers).toEqual([1, 2, 3, 4, 5]);
});

test("changes during a write share the next one, and resolve only once stored", async () => {
  const { set, release } = holdWrite();
  const store = numbers();
  const first = add(store, 1);
  await vi.waitFor(() => expect(set).toHaveBeenCalledTimes(1));
  let stored = false;
  const later = Promise.all([add(store, 2), add(store, 3)]).then(() => {
    stored = true;
  });
  await new Promise((resolve) => setTimeout(resolve));
  expect(stored).toBe(false);
  release();
  await Promise.all([first, later]);
  expect(set).toHaveBeenCalledTimes(2);
  expect(session.data.numbers).toEqual([1, 2, 3]);
});

test("a failed write reaches every caller of its batch, and the next write works", async () => {
  vi.spyOn(session, "set").mockRejectedValueOnce(new Error("full"));
  const store = numbers();
  const results = await Promise.allSettled([add(store, 1), add(store, 2)]);
  expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"]);
  await add(store, 3);
  expect(session.data.numbers).toEqual([3]);
});

test("a change that throws fails alone", async () => {
  const store = numbers();
  const broken = store.update(() => {
    throw new Error("gone");
  });
  const fine = add(store, 1);
  await expect(broken).rejects.toThrow("gone");
  await fine;
  expect(session.data.numbers).toEqual([1]);
});

test("changes that leave the state as it was are not written", async () => {
  const store = numbers();
  await add(store, 1);
  const set = vi.spyOn(session, "set");
  await store.update(() => {});
  expect(set).not.toHaveBeenCalled();
});

test("removing waits for pending writes, and later changes start over", async () => {
  const store = numbers();
  const before = add(store, 1);
  const removed = store.remove();
  const after = add(store, 2);
  await Promise.all([before, removed, after]);
  expect(session.data.numbers).toEqual([2]);
});
