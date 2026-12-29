import { beforeEach, expect, test, vi } from "vitest";
import { setEnabled, setSafeMode } from "../src/core/state";
import { rowHeight, sidebarCompact } from "../src/features/sidebar-compact";
import { fakeBrowser } from "./fake-browser";

// The tab sidebar itself stays off, so panel.ts only needs elements it can write text to.
let fake: ReturnType<typeof fakeBrowser>;
const attributes = new Set<string>();
const properties = new Map<string, string>();
const elements = new Map<string, { textContent?: string; addEventListener(): void }>();

const element = (id: string) => {
  const found = elements.get(id) ?? { addEventListener() {} };
  elements.set(id, found);
  return found;
};

async function openPanel() {
  vi.resetModules();
  await import("../src/sidebar/panel");
}

beforeEach(() => {
  fake = fakeBrowser();
  Object.assign(fake.browser, { windows: { getCurrent: async () => ({ id: 1 }) } });
  attributes.clear();
  properties.clear();
  elements.clear();
  vi.stubGlobal("document", {
    getElementById: element,
    querySelectorAll: () => [], // Static texts.
    documentElement: {
      setAttribute: (name: string) => attributes.add(name),
      removeAttribute: (name: string) => attributes.delete(name),
      style: {
        setProperty: (name: string, value: string) => properties.set(name, value),
        removeProperty: (name: string) => properties.delete(name),
      },
    },
  });
});

const compactHeight = () =>
  attributes.has("data-compact") ? properties.get("--row-height") : "off";
const shows = (height: string) => vi.waitFor(() => expect(compactHeight()).toBe(height));

test("the open sidebar follows the feature, safe mode and the row height", async () => {
  await openPanel();
  await vi.waitFor(() => expect(element("message").textContent).toContain("Tab sidebar is off"));
  expect(compactHeight()).toBe("off");

  await setEnabled(sidebarCompact.id, true);
  await shows("24px");
  await fake.browser.storage.local.set({ [rowHeight.key]: 40 });
  await shows("40px");
  await setSafeMode(true);
  await shows("off");
  await setSafeMode(false);
  await shows("40px");
  await setEnabled(sidebarCompact.id, false);
  await shows("off");
});

test("a row height that cannot be read does not hide the sidebar status", async () => {
  const { local } = fake.browser.storage;
  const get = local.get;
  local.get = async (keys) => {
    if (keys === rowHeight.key) throw new Error("broken");
    return get(keys);
  };
  await setEnabled(sidebarCompact.id, true);
  await openPanel();
  await vi.waitFor(() => expect(element("message").textContent).toContain("Tab sidebar is off"));
  expect(compactHeight()).toBe("24px");
});
