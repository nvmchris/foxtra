import { beforeEach, expect, test, vi } from "vitest";
import type { Feature } from "../src/core/feature";
import { setting } from "../src/core/settings";
import { setEnabled, setSafeMode } from "../src/core/state";
import { fakeBrowser, fakeFeature } from "./fake-browser";

const features = vi.hoisted(() => [] as Feature[]);
vi.mock("../src/core/features", () => ({ features }));

/** Only what the options page uses; there is no DOM in the test environment. */
class FakeElement {
  children: FakeElement[] = [];
  parentElement: FakeElement | null = null;
  id = "";
  className = "";
  type = "";
  checked = false;
  disabled = false;
  hidden = false;
  value = "";
  attributes: Record<string, string> = {};
  private text = "";
  private handlers: Record<string, (event?: unknown) => void> = {};
  constructor(readonly tag: string) {}
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join("");
  }
  set textContent(value: string) {
    this.text = value;
    this.children = [];
  }
  append(...items: (FakeElement | string)[]) {
    const nodes = items.map((item) => {
      if (typeof item !== "string") return item;
      const node = new FakeElement("#text");
      node.textContent = item;
      return node;
    });
    for (const node of nodes) node.parentElement = this;
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: FakeElement[]) {
    this.children = [];
    this.append(...nodes);
  }
  removeAttribute(name: string) {
    delete this.attributes[name];
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  addEventListener(event: string, handler: (event?: unknown) => void) {
    this.handlers[event] = handler;
  }
  fire(event: string, payload?: unknown) {
    this.handlers[event]?.(payload);
  }
  closest(tag: string): FakeElement | null {
    return this.tag === tag ? this : (this.parentElement?.closest(tag) ?? null);
  }
  focus() {
    activeElement = this;
  }
  dispatchEvent(event: { type: string }) {
    this.fire(event.type);
  }
  scrollIntoView() {
    scrolled.push(this.id);
  }
  contains(node: FakeElement): boolean {
    return this.all().includes(node);
  }
  all(): FakeElement[] {
    return [this, ...this.children.flatMap((c) => c.all())];
  }
}

let activeElement: FakeElement | null;
let scrolled: string[];
let hashListeners: (() => void)[];
let main: FakeElement;
let fake: ReturnType<typeof fakeBrowser>;

const flush = () => new Promise((resolve) => setTimeout(resolve));
const row = (id: string) => {
  const found = main.all().find((e) => e.id === `feature-${id}`);
  if (!found) throw new Error(`no row for ${id}`);
  return found;
};
const find = (id: string, match: (e: FakeElement) => boolean) => {
  const found = row(id).all().find(match);
  if (!found) throw new Error(`nothing found in ${id}`);
  return found;
};
const toggle = (id: string) => find(id, (e) => e.tag === "input");
const grant = (id: string) => find(id, (e) => e.tag === "button");
const live = (id: string) =>
  row(id)
    .all()
    .filter((e) => e.attributes.role === "status");
const messages = (id: string) =>
  live(id)
    .map((e) => e.textContent)
    .join("");
const pageError = () => main.all().find((e) => e.id === "error")?.textContent;

async function click(id: string, on: boolean) {
  toggle(id).checked = on;
  toggle(id).fire("change");
  await flush();
}

async function open(...list: Feature[]) {
  features.splice(0, features.length, ...list);
  await import("../src/options/options");
  await flush();
}

beforeEach(() => {
  vi.resetModules();
  fake = fakeBrowser();
  activeElement = null;
  main = new FakeElement("main");
  const error = new FakeElement("p");
  error.id = "error";
  const notice = new FakeElement("p");
  notice.id = "notice";
  const root = new FakeElement("div");
  root.id = "features";
  const search = new FakeElement("input");
  search.id = "search";
  const searchStatus = new FakeElement("p");
  searchStatus.id = "search-status";
  main.append(error, notice, search, searchStatus, root);
  scrolled = [];
  hashListeners = [];
  vi.stubGlobal("document", {
    createElement: (tag: string) => new FakeElement(tag),
    documentElement: {},
    querySelectorAll: () => [], // Static texts.
    getElementById: (id: string) => main.all().find((e) => e.id === id),
    get activeElement() {
      return activeElement;
    },
  });
  vi.stubGlobal("location", { hash: "" });
  vi.stubGlobal("window", {
    addEventListener: (_event: string, handler: () => void) => hashListeners.push(handler),
  });
});

test("switching on and off stores the choice and updates the row", async () => {
  await open(fakeFeature("a"));
  expect(toggle("a").disabled).toBe(false);
  await click("a", true);
  expect(fake.browser.storage.local.data["enabled:a"]).toBe(true);
  expect(row("a").textContent).toContain("On");
  await click("a", false);
  expect(row("a").textContent).toContain("Off");
});

test("follows changes made elsewhere and keeps the same elements and focus", async () => {
  await open(fakeFeature("a", { permissions: ["tabs"] }), fakeFeature("b"));
  const before = row("a");
  const control = toggle("a");
  control.focus();

  await setEnabled("b", true);
  await flush();
  expect(toggle("b").checked).toBe(true);

  await setSafeMode(true);
  await flush();
  expect(messages("b")).toBe("Stopped. Safe mode is on.");

  await setSafeMode(false);
  await fake.browser.permissions.request({ permissions: ["tabs"] });
  await setEnabled("a", true);
  await flush();
  expect(messages("a")).toBe("");

  fake.browser.permissions.revoke("tabs");
  await flush();
  expect(messages("a")).toBe('Stopped. It needs the "tabs" permission.');
  expect(grant("a").hidden).toBe(false);

  grant("a").focus();
  await fake.browser.permissions.request({ permissions: ["tabs"] });
  await flush();
  expect(grant("a").hidden).toBe(true);
  expect(activeElement).toBe(control);
  expect(row("a")).toBe(before);
  expect(toggle("a")).toBe(control);
});

test("a declined permission is announced in a live region that already exists", async () => {
  await open(fakeFeature("a", { permissions: ["tabs"] }));
  const regions = live("a");
  fake.browser.permissions.answer = false;
  await click("a", true);
  expect(toggle("a").checked).toBe(false);
  expect(live("a")).toEqual(regions);
  expect(messages("a")).toContain("which was not allowed");
});

test("the decline message goes when the feature is switched off", async () => {
  await open(fakeFeature("a", { permissions: ["tabs"] }));
  await click("a", true);
  fake.browser.permissions.revoke("tabs");
  await flush();
  fake.browser.permissions.answer = false;
  grant("a").fire("click");
  await flush();
  expect(messages("a")).toContain("which was not allowed");

  await click("a", false);
  expect(messages("a")).toBe("");
});

test("a failed write is reported in the row and the switch goes back", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await open(fakeFeature("a"));
  vi.spyOn(fake.browser.storage.local, "set").mockRejectedValueOnce(new Error("full"));
  await click("a", true);
  expect(toggle("a").checked).toBe(false);
  expect(messages("a")).toBe("Could not switch on a.");
});

test("a failed read is reported on the page until a read works again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await open(fakeFeature("a"));
  vi.spyOn(fake.browser.storage.local, "get").mockRejectedValueOnce(new Error("broken"));
  await setEnabled("a", true);
  await flush();
  expect(pageError()).toContain("Could not read");

  await setEnabled("a", false);
  await flush();
  expect(pageError()).toBe("");
});

test("the safe mode switch stops everything and keeps the selection", async () => {
  await open(fakeFeature("a"));
  await click("a", true);
  const safe = main
    .all()
    .find((e) => e.tag === "label" && e.textContent === "Stop all features")
    ?.children.find((e) => e.tag === "input") as FakeElement;
  safe.checked = true;
  safe.fire("change");
  await flush();
  expect(messages("a")).toBe("Stopped. Safe mode is on.");
  safe.checked = false;
  safe.fire("change");
  await flush();
  expect(messages("a")).toBe("");
  expect(toggle("a").checked).toBe(true);
});

test("a setting shows the stored value, rejects bad input and saves good input", async () => {
  const count = setting("a.count", 3, (v) => typeof v === "number");
  const control = { type: "number", label: "Count", min: 1 } as const;
  await open(fakeFeature("a", { settings: [{ setting: count, control }] }));
  const input = find("a", (e) => e.tag === "input" && e.id === "a.count");
  expect(input.value).toBe("3");
  input.fire("blur");
  await flush();
  expect(fake.browser.storage.local.data["a.count"]).toBeUndefined();

  input.value = "0";
  input.fire("blur");
  await flush();
  expect(input.attributes["aria-invalid"]).toBe("true");
  expect(row("a").textContent).toContain("Enter a number of at least 1.");

  input.value = "5";
  input.fire("blur");
  await flush();
  expect(fake.browser.storage.local.data["a.count"]).toBe(5);
  expect(input.attributes["aria-invalid"]).toBeUndefined();

  const undo = main.all().find((e) => e.textContent === "Undo" && e.tag === "button");
  undo?.fire("click");
  await flush();
  expect(input.value).toBe("3");

  await fake.browser.storage.local.set({ "a.count": 8 });
  await flush();
  expect(input.value).toBe("8");
});

const byId = (id: string) => main.all().find((e) => e.id === id) as FakeElement;
const section = (id: string) => row(id).closest("section") as FakeElement;
const result = () => byId("search-status").textContent;

function type(value: string) {
  byId("search").value = value;
  byId("search").fire("input");
}

/** Two categories, so that hiding one of them can be seen. */
const searchable = () => [
  fakeFeature("a", { name: "Tab groups", category: "tabs" }),
  fakeFeature("b", { name: "Dark pages", category: "privacy" }),
];

test("search hides rows and categories at once and announces only after a pause", async () => {
  await open(...searchable());
  vi.useFakeTimers();
  type("dar");
  expect(row("a").hidden).toBe(true);
  expect(section("a").hidden).toBe(true);
  expect(row("b").hidden).toBe(false);
  expect(section("b").hidden).toBe(false);
  vi.advanceTimersByTime(400);
  type("dark");
  vi.advanceTimersByTime(400);
  expect(result()).toBe("");
  vi.advanceTimersByTime(100);
  expect(result()).toBe("1 setting matches.");
  vi.useRealTimers();
});

test("says when nothing matches, and takes it back when the field is emptied", async () => {
  await open(...searchable());
  vi.useFakeTimers();
  type(" wibble ");
  vi.runAllTimers();
  expect(result()).toBe('No settings match "wibble".');
  type("");
  expect(result()).toBe("");
  expect(section("a").hidden).toBe(false);
  expect(section("b").hidden).toBe(false);
  vi.useRealTimers();
});

test("Escape clears a filled search field and does nothing in an empty one", async () => {
  await open(...searchable());
  vi.useFakeTimers();
  type("dark");
  byId("search").fire("keydown", { key: "Escape" });
  expect(byId("search").value).toBe("");
  expect(row("a").hidden).toBe(false);
  vi.runAllTimers();
  expect(result()).toBe("");

  row("a").hidden = true; // Would be reset if Escape filtered again.
  byId("search").fire("keydown", { key: "Escape" });
  expect(row("a").hidden).toBe(true);
  vi.useRealTimers();
});

test("the filter holds while a feature is switched on and off", async () => {
  await open(...searchable());
  type("dark");
  for (const on of [true, false]) {
    await setEnabled("a", on);
    await flush();
    expect(toggle("a").checked).toBe(on);
    expect(row("a").hidden).toBe(true);
    expect(section("a").hidden).toBe(true);
    expect(row("b").hidden).toBe(false);
  }
});

const notice = () => main.all().find((e) => e.id === "notice")?.textContent;

test("an address with a feature id scrolls to its row and focuses it", async () => {
  vi.stubGlobal("location", { hash: "#b" });
  await open(fakeFeature("a"), fakeFeature("b"));
  expect(scrolled).toEqual(["feature-b"]);
  expect(activeElement).toBe(row("b"));
  expect(row("b").attributes.tabindex).toBe("-1");
  expect(notice()).toBe("");
});

test("an unknown id shows a notice and leaves every row in place", async () => {
  vi.stubGlobal("location", { hash: "#xyz" });
  await open(fakeFeature("a"));
  expect(notice()).toBe('No feature called "xyz". Showing all settings.');
  expect(scrolled).toEqual([]);
  expect(row("a")).toBeDefined();
});

test("a malformed id is reported as unknown and does not throw", async () => {
  vi.stubGlobal("location", { hash: "#%E0%A4%A" });
  await open(fakeFeature("a"));
  expect(notice()).toContain("No feature called");
});

test("an id is looked up as text, never as a selector", async () => {
  vi.stubGlobal("location", { hash: "#a%5D%20%2C%20b" });
  await open(fakeFeature("a"));
  expect(notice()).toBe('No feature called "a] , b". Showing all settings.');
});

test("a changed hash while the page is open moves focus to that feature", async () => {
  vi.stubGlobal("location", { hash: "" });
  await open(fakeFeature("a"), fakeFeature("b"));
  expect(hashListeners.length).toBe(1);
  vi.stubGlobal("location", { hash: "#a" });
  hashListeners[0]();
  expect(activeElement).toBe(row("a"));
  expect(scrolled).toEqual(["feature-a"]);
});

test("a hash clears a search filter that hides the target", async () => {
  vi.stubGlobal("location", { hash: "" });
  await open(...searchable());
  type("dark");
  vi.stubGlobal("location", { hash: "#a" });
  hashListeners[0]();
  expect(byId("search").value).toBe("");
  expect(row("a").hidden).toBe(false);
  expect(activeElement).toBe(row("a"));
});

test("the toolbar badge can be turned off", async () => {
  await open();
  const box = byId("error")
    .parentElement?.all()
    .find((e) => e.tag === "input" && e.attributes.role === "switch") as FakeElement;
  expect(box.checked).toBe(true);
  box.checked = false;
  box.fire("change");
  await flush();
  expect(fake.browser.storage.local.data["core.badgeEnabled"]).toBe(false);
});
