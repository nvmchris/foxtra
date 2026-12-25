import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { enableFeature } from "../src/core/permissions";
import { readStatus, setEnabled } from "../src/core/state";
import { applyPreset, availablePresets, initPresets } from "../src/popup/presets";
import { fakeBrowser, fakeFeature } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
beforeEach(() => {
  fake = fakeBrowser();
});

const features = [
  fakeFeature("tab-search", { permissions: ["tabs"] }),
  fakeFeature("tab-sidebar", { permissions: ["tabs"], origins: ["<all_urls>"] }),
  fakeFeature("unrelated"),
];
const enabled = async () => (await readStatus(features)).filter((s) => s.enabled).map((s) => s.id);
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

test("only registered features are offered, and empty presets are left out", () => {
  expect(availablePresets(features).map((p) => [p.name, p.features.map((f) => f.id)])).toEqual([
    ["Find tabs", ["tab-search", "tab-sidebar"]],
  ]);
});

test("a preset asks once, at once, for everything it needs", async () => {
  const request = vi.spyOn(fake.browser.permissions, "request");
  const done = applyPreset(features.slice(0, 2), []);
  expect(request).toHaveBeenCalledExactlyOnceWith({
    permissions: ["tabs"],
    origins: ["<all_urls>"],
  });
  await done;
  expect(await enabled()).toEqual(["tab-search", "tab-sidebar"]);
});

test("the background switches the features on when the popup is gone", async () => {
  await boot(features).settled();
  // The prompt closed the popup: its promise never settles.
  vi.spyOn(fake.browser.permissions, "request").mockReturnValueOnce(new Promise(() => {}));
  applyPreset(features.slice(0, 2), []);
  expect(await enabled()).toEqual([]);
  for (const name of ["tabs", "<all_urls>"]) fake.browser.permissions.granted.add(name);
  fake.browser.permissions.onAdded.emit();
  await vi.waitFor(async () => expect(await enabled()).toEqual(["tab-search", "tab-sidebar"]));
});

test("a granted request switches on even if forgetting it fails", async () => {
  vi.spyOn(fake.browser.storage.session, "remove").mockRejectedValueOnce(new Error("nope"));
  expect(await enableFeature(features[0], [])).toEqual({ ok: true });
  expect(await enabled()).toEqual(["tab-search"]);
});

test("a refused or expired request is not switched on by a later grant", async () => {
  await boot(features).settled();
  fake.browser.permissions.answer = false;
  await enableFeature(features[0], []);
  fake.browser.permissions.answer = true;
  await fake.browser.permissions.request({ permissions: ["tabs"] });
  await tick();
  expect(await enabled()).toEqual([]);

  await fake.browser.storage.session.set({
    "core.pendingEnable": { ids: ["tab-search"], until: Date.now() - 1 },
  });
  fake.browser.permissions.onAdded.emit();
  await tick();
  expect(await enabled()).toEqual([]);
});

function element() {
  const el = {
    textContent: "",
    hidden: true,
    children: [] as unknown[],
    listeners: {} as Record<string, () => void>,
    append: (...nodes: unknown[]) => void el.children.push(...nodes),
    replaceChildren: (...nodes: unknown[]) => void el.children.splice(0, Infinity, ...nodes),
    setAttribute: () => {},
    focus: () => {},
    addEventListener: (type: string, listener: () => void) => {
      el.listeners[type] = listener;
    },
  };
  return el;
}

async function open() {
  const ids = ["presets", "preset-list", "preset-message", "presets-skip", "presets-toggle"];
  const page = Object.fromEntries(ids.map((id) => [`#${id}`, element()]));
  const doc = { createElement: element, querySelector: (id: string) => page[id] };
  await initPresets(features, doc as unknown as Document, () => {});
  return page;
}

test("shown on first run without switching anything on, skipped for good, opened again", async () => {
  const first = await open();
  expect(first["#presets"].hidden).toBe(false);
  expect(await enabled()).toEqual([]);
  first["#presets-skip"].listeners.click();
  await tick();
  const later = await open();
  expect(later["#presets"].hidden).toBe(true);
  later["#presets-toggle"].listeners.click();
  expect(later["#presets"].hidden).toBe(false);
});

test("not shown to someone who already has a feature on", async () => {
  await setEnabled("unrelated", true);
  expect((await open())["#presets"].hidden).toBe(true);
});
