import { expect, test, vi } from "vitest";
import { setEnabled, setSafeMode } from "../src/core/state";
import type { PopupSection } from "../src/popup/actions";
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
  addEventListener() {}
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
  await select(["a", { name: "A", popup: { section } }]);
  await setSafeMode(true);
  expect(await open()).toEqual({ list: "A|Not running: safe mode is on.", safeMode: true });
});

test("a feature with a revoked permission says what it needs", async () => {
  const { browser } = fakeBrowser();
  await select(["a", { name: "A", permissions: ["scripting"], popup: { section } }]);
  browser.permissions.granted.add("scripting");
  browser.permissions.revoke("scripting");
  expect((await open()).list).toBe('A|Not running: needs the "scripting" permission.');
});

test("a feature kept off by a conflict says so", async () => {
  fakeBrowser();
  await select(["a", { name: "A" }], ["b", { name: "B", conflicts: ["a"], popup: { section } }]);
  expect((await open()).list).toBe("A|B|B cannot be on together with A. Switch A off first.");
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
  const { list, fail } = await render(
    { name: "One", section: rejecting },
    { name: "Two", section },
  );
  expect(list).toBe("One|Broken|This section could not be shown.|Two|Controls|button");
  expect(fail).toHaveBeenCalledTimes(1);
});

test("a section that never finishes does not hold back the others", async () => {
  const slow: PopupSection = { title: "Slow", render: () => new Promise<void>(() => {}) };
  const { list } = await render({ name: "One", section: slow }, { name: "Two", section });
  expect(list).toBe("One|Slow|Two|Controls|button");
});

test("the empty status element stays in the accessibility tree", async () => {
  // A plain string keeps tsc from asking for Node types, which the project does not install.
  const fs: string = "node:fs";
  const css = (await import(fs)).readFileSync("static/popup/popup.css", "utf8");
  expect(css).not.toMatch(/#message[^{]*\{[^}]*(display:\s*none|visibility:\s*hidden)/);
});
