// @vitest-environment jsdom
// WCAG 2.2 AA checks of every page: the real HTML and script, against the fake browser, run through axe.
// Contrast needs layout, so it is checked from the colour variables in contrast.test.ts instead.
import { readFileSync } from "node:fs";
import axe from "axe-core";
import { beforeEach, expect, test, vi } from "vitest";
import { features } from "../src/core/features";
import { needsOf } from "../src/core/permissions";
import { setEnabled, setSafeMode } from "../src/core/state";
import { FakeEvent, fakeBrowser } from "./fake-browser";

// Every page of the extension. A new one (a new tab page, say) gets a line here and a test below.
const PAGES = {
  popup: {
    html: "popup/popup.html",
    css: "popup/popup.css",
    load: () => import("../src/popup/popup"),
  },
  options: {
    html: "options.html",
    css: "options.css",
    load: () => import("../src/options/options"),
  },
  changelog: {
    html: "changelog.html",
    css: "options.css",
    load: () => import("../src/options/changelog-page"),
  },
  sidebar: {
    html: "sidebar/sidebar.html",
    css: "sidebar/sidebar.css",
    load: () => import("../src/sidebar/panel"),
  },
};

const read = (path) => readFileSync(`static/${path}`, "utf8");

const TABS = [
  { id: 1, title: "Example", url: "https://example.com/", active: true, pinned: false },
  { id: 2, title: "Mail", url: "https://mail.example.org/", pinned: true, audible: true },
  { id: 3, title: "News", url: "https://news.example.net/", groupId: 7 },
  { id: 4, title: "", url: "https://docs.example.com/", groupId: 7, openerTabId: 3 },
].map((tab, index) => ({
  index,
  windowId: 1,
  active: false,
  pinned: false,
  audible: false,
  groupId: -1,
  ...tab,
}));

let fake;
let errors;

/** What the shared fake does not have. */
function extendFake() {
  const { browser } = fake;
  browser.tabs.rows = structuredClone(TABS);
  const event = () => new FakeEvent();
  Object.assign(browser.tabs, {
    get: async (id) => structuredClone(browser.tabs.rows.find((tab) => tab.id === id)),
    update: async () => {},
    onRemoved: event(),
    onMoved: event(),
    onActivated: event(),
    onAttached: event(),
    onDetached: event(),
  });
  const data = new Map();
  Object.assign(browser, {
    windows: {
      getCurrent: async () => ({ id: 1 }),
      getAll: async () => [{ id: 1, type: "normal" }],
    },
    sessions: {
      getTabValue: async (id) => data.get(id),
      setTabValue: async (id, _key, value) => data.set(id, value),
      getRecentlyClosed: async () => [
        { lastModified: 0, tab: { sessionId: "a", title: "Closed", url: "https://example.com/c" } },
      ],
    },
    tabGroups: {
      query: async () => [{ id: 7, windowId: 1, title: "Reading", color: "blue" }],
      onCreated: event(),
      onUpdated: event(),
      onRemoved: event(),
      onMoved: event(),
    },
    commands: {
      getAll: async () => [
        { name: "_execute_action", description: "Open the Foxtra popup", shortcut: "Alt+F" },
        { name: "last-used-tab", description: "Switch to the last used tab", shortcut: "" },
      ],
      update: async () => {},
      reset: async () => {},
      onCommand: event(),
    },
  });
}

/** Switches on every feature that can run beside the others, and grants what they need. */
async function turnOn(skipPermission) {
  for (const feature of features) {
    const { permissions, origins } = needsOf(feature);
    for (const name of [...permissions, ...origins]) {
      if (name !== skipPermission) fake.browser.permissions.granted.add(name);
    }
    await setEnabled(feature.id, true);
  }
}

async function open(name) {
  const page = PAGES[name];
  const parsed = new DOMParser().parseFromString(read(page.html), "text/html");
  document.replaceChild(
    document.importNode(parsed.documentElement, true),
    document.documentElement,
  );
  // So that rules which hide elements count.
  const style = document.createElement("style");
  style.textContent = read(page.css);
  document.head.append(style);
  vi.resetModules();
  await page.load();
}

const $ = (selector) => document.querySelector(selector);

/** Waits until the page shows `selector`. */
const shown = (selector) =>
  vi.waitFor(() => expect($(selector), selector).not.toBeNull(), { timeout: 4000 });

async function violations() {
  // Lets pending renders finish.
  await new Promise((resolve) => setTimeout(resolve, 50));
  const result = await axe.run(document, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] },
    rules: { "color-contrast": { enabled: false } },
  });
  return result.violations.map(
    ({ id, help, nodes }) => `${id}: ${help} at ${nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );
}

/** The page has no violation, and it got there without an error. */
async function expectAccessible() {
  expect(await violations()).toEqual([]);
  expect(errors).toEqual([]);
}

beforeEach(() => {
  fake = fakeBrowser();
  extendFake();
  errors = [];
  vi.spyOn(console, "error").mockImplementation((...args) => {
    errors.push(args);
  });
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal("__CHANGELOG__", "## [Unreleased]\n\n### Added\n\n- A thing.\n");
  location.hash = "";
});

test("popup on first run, with the presets open", async () => {
  await open("popup");
  await shown("#preset-list li");
  expect($("#presets").hidden).toBe(false);
  await expectAccessible();
});

test("popup with features on, a missing permission and the arrange editor", async () => {
  await turnOn("sessions");
  await open("popup");
  await shown("#features li");
  await shown("#features button[aria-label^='Allow access']");
  await shown("#site-toggles input");
  await expectAccessible();
  $("#arrange-toggle").click();
  await shown("#arrange li");
  await expectAccessible();
});

test("popup in safe mode", async () => {
  await turnOn();
  await setSafeMode(true);
  await open("popup");
  await shown("#features li");
  expect($("#safe-mode").hidden).toBe(false);
  await expectAccessible();
});

test("options with features on and off, errors and open permissions", async () => {
  await turnOn("sessions");
  await setEnabled(features[0].id, false);
  location.hash = "#no-such-feature";
  await open("options");
  await shown("input[role='switch']:checked");
  expect($("#notice").textContent).toContain("No feature called");
  for (const details of document.querySelectorAll("details")) details.open = true;
  await shown(".setting input[type='number']:enabled");
  const number = $(".setting input[type='number']:enabled");
  number.value = "-1";
  number.dispatchEvent(new Event("blur"));
  await shown("[aria-invalid='true']");
  await expectAccessible();
});

test("changelog", async () => {
  await open("changelog");
  await shown("main li");
  await expectAccessible();
});

test("sidebar while the feature is off", async () => {
  await open("sidebar");
  await vi.waitFor(() => expect($("#action").hidden).toBe(false));
  await expectAccessible();
});

test("sidebar with tabs, a group, a selection and the tab menu", async () => {
  await turnOn();
  await open("sidebar");
  await shown(".tab[data-group]");
  await shown("#tabs .tab[data-id='1']");
  $("#tabs .tab[data-id='1']").click();
  expect($("#bulk").hidden).toBe(false);
  await expectAccessible();
  $("#tabs .tab[data-id='1']").dispatchEvent(
    new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
  );
  await shown("[role='menu']");
  await expectAccessible();
});
