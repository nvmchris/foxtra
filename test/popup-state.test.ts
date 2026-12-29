import { expect, test, vi } from "vitest";
import { setEnabled, setSafeMode } from "../src/core/state";
import type { PopupAction, PopupSection } from "../src/popup/actions";
import { type Entry, renderEntries } from "../src/popup/render";
import { fakeBrowser, fakeFeature } from "./fake-browser";

const features = vi.hoisted(() => [] as import("../src/core/feature").Feature[]);
vi.mock("../src/core/features", () => ({ features }));

/** Just enough of the DOM for popup.ts and renderEntries. */
class FakeElement {
  hidden = false;
  className = "";
  children: FakeElement[] = [];
  private own = "";
  get textContent() {
    return this.own;
  }
  set textContent(value: string) {
    this.own = value;
    this.children = [];
  }
  append(...nodes: FakeElement[]) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: FakeElement[]) {
    this.own = "";
    this.children = nodes;
  }
  disabled = false;
  click = () => {};
  attributes: Record<string, string> = {};
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  addEventListener(_type: string, listener: () => void) {
    this.click = listener;
  }
}
const createElement = () => new FakeElement();
const text = (el: FakeElement): string =>
  [el.textContent, ...el.children.map(text)].filter(Boolean).join("|");

/** Runs popup.ts against the current `browser` and returns its elements. */
async function open() {
  const elements = {
    "#features": createElement(),
    "#message": createElement(),
    "#options": createElement(),
    "#safe-mode": Object.assign(createElement(), { hidden: true }),
  };
  vi.stubGlobal("document", {
    createElement,
    addEventListener: () => {}, // Keyboard navigation.
    documentElement: {},
    querySelectorAll: () => [], // Static texts.
    querySelector: (selector: keyof typeof elements) => elements[selector],
  });
  vi.resetModules();
  await import("../src/popup/popup");
  await new Promise((resolve) => setTimeout(resolve));
  return { list: text(elements["#features"]), safeMode: !elements["#safe-mode"].hidden };
}

const section: PopupSection = {
  title: "Controls",
  render: (el) => {
    el.textContent = "button";
  },
};

const go: PopupAction = { id: "go", label: "Go", run: () => {} };

async function select(...parts: Parameters<typeof fakeFeature>[]) {
  features.splice(0, features.length, ...parts.map((args) => fakeFeature(...args)));
  for (const feature of features) await setEnabled(feature.id, true);
}

test("a running feature is shown with its section and no reason", async () => {
  fakeBrowser();
  await select(["a", { name: "A", popup: { section } }]);
  expect(await open()).toEqual({ list: "A|Controls|button", safeMode: false });
});

test("safe mode is announced and nothing is shown as running", async () => {
  fakeBrowser();
  await select(["a", { name: "A", popup: { section, actions: [go] } }]);
  await setSafeMode(true);
  expect(await open()).toEqual({ list: "A|Not running: safe mode is on.", safeMode: true });
});

test("a feature with a revoked permission says what it needs", async () => {
  const { browser } = fakeBrowser();
  await select(["a", { name: "A", permissions: ["scripting"], popup: { section, actions: [go] } }]);
  browser.permissions.granted.add("scripting");
  browser.permissions.revoke("scripting");
  expect((await open()).list).toBe('A|Not running: needs the "scripting" permission.|Allow access');
});

test("a feature kept off by a conflict says so", async () => {
  fakeBrowser();
  await select(
    ["a", { name: "A" }],
    ["b", { name: "B", conflicts: ["a"], popup: { section, actions: [go] } }],
  );
  expect((await open()).list).toBe("A|B|B cannot be on together with A. Switch A off first.");
});

const entry = (name: string, section: PopupSection): Entry => ({
  id: name,
  name,
  section,
  actions: [],
});

async function render(...entries: Entry[]) {
  const root = createElement();
  const fail = vi.fn();
  renderEntries(
    root as unknown as HTMLElement,
    entries,
    { createElement } as unknown as Document,
    fail,
  );
  await new Promise((resolve) => setTimeout(resolve));
  return { list: text(root), fail };
}

test("an async section that fails shows the message instead of its partial content", async () => {
  const rejecting: PopupSection = {
    title: "Broken",
    render: async (el) => {
      el.textContent = "Loading";
      throw new Error("boom");
    },
  };
  const { list, fail } = await render(entry("One", rejecting), entry("Two", section));
  expect(list).toBe("One|Broken|This section could not be shown.|Two|Controls|button");
  expect(fail).toHaveBeenCalledTimes(1);
});

test("a section that never finishes does not hold back the others", async () => {
  const slow: PopupSection = { title: "Slow", render: () => new Promise<void>(() => {}) };
  const { list } = await render(entry("One", slow), entry("Two", section));
  expect(list).toBe("One|Slow|Two|Controls|button");
});

test("an availability check that never settles does not hold back the popup", async () => {
  fakeBrowser();
  const stuck = { ...go, label: "Stuck", available: () => new Promise<never>(() => {}) };
  await select(["a", { name: "A", popup: { actions: [stuck] } }], ["b", { popup: { section } }]);
  expect((await open()).list).toBe("A|Stuck|Checking...|b|Controls|button");
});

/** Renders one action, clicks it and returns the text under its button. */
async function click(run: PopupAction["run"]) {
  const root = createElement();
  renderEntries(
    root as unknown as HTMLElement,
    [{ id: "a", name: "A", actions: [{ action: { ...go, run }, availability: { ok: true } }] }],
    { createElement } as unknown as Document,
    () => {},
  );
  const [button, note] = root.children[0].children[1].children;
  button.click();
  await new Promise((resolve) => setTimeout(resolve));
  expect(note.attributes["aria-live"]).toBe("polite");
  return note.textContent;
}

test("a finished action is confirmed, with its own text if it returns one", async () => {
  expect(await click(() => {})).toBe("Done.");
  expect(await click(async () => "Copied 5 links")).toBe("Copied 5 links");
});

test("empty status elements stay in the accessibility tree", async () => {
  // A plain string keeps tsc from asking for Node types, which the project does not install.
  const fs: string = "node:fs";
  const css = (await import(fs)).readFileSync("static/popup/popup.css", "utf8");
  expect(css).not.toMatch(/(#message|\.status)[^{]*\{[^}]*(display:\s*none|visibility:\s*hidden)/);
});
