import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { send } from "../src/core/messaging";
import { setEnabled } from "../src/core/state";
import { formDirtyTabIds, tabFormGuard } from "../src/features/tab-form-guard";
import { type Field, hasUnsavedInput, isEdited } from "../src/features/tab-form-guard.content";
import { FakeEvent, fakeBrowser } from "./fake-browser";

const field = (partial: Partial<Field> & { tagName: string }): Field => ({
  value: "",
  defaultValue: "",
  ...partial,
});

test("a field counts as unsaved only when it differs from the loaded value", () => {
  expect(isEdited(field({ tagName: "INPUT", type: "text", value: "a", defaultValue: "a" }))).toBe(
    false,
  );
  expect(isEdited(field({ tagName: "INPUT", type: "text", value: "b", defaultValue: "a" }))).toBe(
    true,
  );
  expect(isEdited(field({ tagName: "TEXTAREA", value: "x", defaultValue: "" }))).toBe(true);
  expect(
    isEdited(field({ tagName: "INPUT", type: "checkbox", checked: true, defaultChecked: false })),
  ).toBe(true);
  expect(isEdited(field({ tagName: "INPUT", type: "hidden", value: "x", defaultValue: "" }))).toBe(
    false,
  );
  expect(
    isEdited(
      field({
        tagName: "SELECT",
        options: [
          { selected: false, defaultSelected: true },
          { selected: true, defaultSelected: false },
        ],
      }),
    ),
  ).toBe(true);
  expect(hasUnsavedInput([])).toBe(false);
  expect(
    hasUnsavedInput([field({ tagName: "INPUT", type: "text", value: "a", defaultValue: "a" })]),
  ).toBe(false);
});

let fake: ReturnType<typeof fakeBrowser>;
const events = {
  onUpdated: new FakeEvent<[number, { status?: string; url?: string }]>(),
  onRemoved: new FakeEvent<[number]>(),
};
beforeEach(() => {
  fake = fakeBrowser();
  Object.assign(fake.browser.tabs, events);
  fake.browser.permissions.granted.add("scripting");
  fake.browser.permissions.granted.add("<all_urls>");
});

const report = (tabId: number, dirty: boolean) => {
  fake.browser.runtime.sender = { tab: { id: tabId } };
  return send("tab-form-guard/dirty", { dirty });
};

test("closing many tabs at once writes the list once", async () => {
  const runtime = boot([tabFormGuard]);
  await setEnabled("tab-form-guard", true);
  await runtime.settled();
  const ids = [1, 2, 3, 4, 5, 6];
  await Promise.all(ids.map((id) => report(id, true)));
  const set = vi.spyOn(fake.browser.storage.session, "set");
  for (const id of ids.slice(0, 5)) events.onRemoved.emit(id);
  await vi.waitFor(async () => expect(await formDirtyTabIds()).toEqual(new Set([6])));
  expect(set).toHaveBeenCalledTimes(1);
});

test("keeps the tabs with unsaved input, forgets them on navigation and close", async () => {
  const runtime = boot([tabFormGuard]);
  await setEnabled("tab-form-guard", true);
  await runtime.settled();
  await report(7, true);
  await report(8, true);
  expect(await formDirtyTabIds()).toEqual(new Set([7, 8]));
  events.onUpdated.emit(7, { status: "complete" });
  await report(8, false);
  expect(await formDirtyTabIds()).toEqual(new Set([7]));
  events.onUpdated.emit(7, { status: "loading" }); // Navigation only started: may be a download.
  await report(8, false);
  expect(await formDirtyTabIds()).toEqual(new Set([7]));
  events.onUpdated.emit(7, { status: "loading", url: "https://example.org/" });
  await vi.waitFor(async () => expect(await formDirtyTabIds()).toEqual(new Set()));
  await report(9, true);
  events.onRemoved.emit(9);
  await vi.waitFor(async () => expect(await formDirtyTabIds()).toEqual(new Set()));
});

test("the state survives the background page being suspended", async () => {
  const runtime = boot([tabFormGuard]);
  await setEnabled("tab-form-guard", true);
  await runtime.settled();
  await report(7, true);
  fake.restart();
  await boot([tabFormGuard]).settled();
  expect(await formDirtyTabIds()).toEqual(new Set([7]));
});

test("switching the feature off leaves no state behind", async () => {
  const runtime = boot([tabFormGuard]);
  await setEnabled("tab-form-guard", true);
  await runtime.settled();
  await report(7, true);
  await setEnabled("tab-form-guard", false);
  await runtime.settled();
  await vi.waitFor(async () => expect(await formDirtyTabIds()).toEqual(new Set()));
});

const injected = () =>
  fake.browser.scripting.executeScript.mock.calls.map((c) => c[0].target.tabId);

test("injects into the open, loaded tabs once, not again after a wake-up", async () => {
  const all = [{ id: 1 }, { id: 2 }, { id: 3, discarded: true }];
  fake.browser.tabs.query = async (filter) =>
    all.filter((t) => filter?.discarded === undefined || !!t.discarded === filter.discarded);
  // A restricted tab refuses and another never finishes: neither may hold up reports.
  fake.browser.scripting.executeScript.mockImplementation(({ target }) =>
    target.tabId === 1 ? Promise.reject(new Error("restricted")) : new Promise<never[]>(() => {}),
  );
  const runtime = boot([tabFormGuard]);
  await setEnabled("tab-form-guard", true);
  await runtime.settled();
  expect(injected()).toEqual([1, 2]);
  await report(2, true);
  fake.restart();
  await boot([tabFormGuard]).settled();
  expect(injected()).toEqual([1, 2]);
});

test("reports from two tabs at once are both kept", async () => {
  const runtime = boot([tabFormGuard]);
  await setEnabled("tab-form-guard", true);
  await runtime.settled();
  await Promise.all([report(7, true), report(8, true)]);
  expect(await formDirtyTabIds()).toEqual(new Set([7, 8]));
});

test("a report that cannot be stored is answered with an error", async () => {
  const runtime = boot([tabFormGuard]);
  await setEnabled("tab-form-guard", true);
  await runtime.settled();
  vi.spyOn(fake.browser.storage.session, "set").mockRejectedValueOnce(new Error("full"));
  await expect(report(7, true)).rejects.toThrow("full");
  await report(8, true);
  expect(await formDirtyTabIds()).toEqual(new Set([8]));
});
