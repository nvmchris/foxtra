import { beforeEach, expect, test, vi } from "vitest";
import { forgottenTabs, selectForgotten, withUrl } from "../src/features/forgotten-tabs";
import { fakeBrowser } from "./fake-browser";

const DAY = 86_400_000;
const NOW = 1_000 * DAY;
const old = (id: number, extra = {}) => ({
  id,
  url: `https://t${id}.test/`,
  lastAccessed: NOW - 10 * DAY,
  ...extra,
});

test("tabs unused for more than the set days are listed, longest unused first", () => {
  const tabs = [
    old(1, { lastAccessed: NOW - 8 * DAY }),
    old(2),
    { id: 3, url: "https://new.test/", lastAccessed: NOW },
  ];
  expect(selectForgotten(tabs, NOW, 7, []).map((t) => t.id)).toEqual([2, 1]);
});

test("the threshold is strict: a tab exactly at the limit is not listed", () => {
  const tab = { id: 1, url: "https://a.test/", lastAccessed: NOW - 7 * DAY };
  expect(selectForgotten([tab], NOW, 7, [])).toEqual([]);
  expect(selectForgotten([{ ...tab, lastAccessed: NOW - 7 * DAY - 1 }], NOW, 7, [])).toHaveLength(
    1,
  );
});

test("pinned, audible, active, private and unknown-age tabs are never listed", () => {
  const tabs = [
    old(1, { pinned: true }),
    old(2, { audible: true }),
    old(3, { active: true }),
    old(4, { incognito: true }),
    { id: 5, url: "https://x.test/", lastAccessed: undefined },
    old(6),
  ];
  expect(selectForgotten(tabs, NOW, 7, []).map((t) => t.id)).toEqual([6]);
});

test("kept URLs are not listed", () => {
  const tabs = [old(1), old(2)];
  expect(selectForgotten(tabs, NOW, 7, ["https://t1.test/"]).map((t) => t.id)).toEqual([2]);
});

test("withUrl adds a URL once", () => {
  expect(withUrl(["a"], "b")).toEqual(["a", "b"]);
  expect(withUrl(["a", "b"], "b")).toEqual(["a", "b"]);
});

/** Just enough of the DOM for the popup section: removing the focused node drops focus to the body. */
class FakeElement {
  children: FakeElement[] = [];
  parent?: FakeElement;
  attributes: Record<string, string> = {};
  listeners: Record<string, ((event: unknown) => void)[]> = {};
  hidden = false;
  value = "";
  private text = "";
  constructor(
    readonly tag: string,
    readonly ownerDocument: FakeDocument,
  ) {}
  get textContent() {
    return this.text;
  }
  set textContent(text: string) {
    this.replaceChildren();
    this.text = text;
  }
  get valueAsNumber() {
    return Number(this.value || Number.NaN);
  }
  contains(node: unknown): boolean {
    return node === this || this.children.some((child) => child.contains(node));
  }
  remove() {
    if (this.contains(this.ownerDocument.activeElement)) this.ownerDocument.activeElement = null;
    this.parent?.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = undefined;
  }
  insertBefore(node: FakeElement, before: FakeElement | null) {
    node.remove();
    node.parent = this;
    const at = before ? this.children.indexOf(before) : this.children.length;
    this.children.splice(at, 0, node);
  }
  append(...nodes: FakeElement[]) {
    for (const node of nodes) this.insertBefore(node, null);
  }
  replaceChildren(...nodes: FakeElement[]) {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  addEventListener(type: string, listener: (event: unknown) => void) {
    this.listeners[type] ??= [];
    this.listeners[type].push(listener);
  }
  dispatch(type: string, event: object = {}) {
    for (const listener of this.listeners[type] ?? []) listener(event);
  }
  focus() {
    const previous = this.ownerDocument.activeElement;
    if (previous === this) return;
    this.ownerDocument.activeElement = this;
    previous?.dispatch("blur");
  }
  click(detail = 0) {
    this.focus();
    this.dispatch("click", { detail });
  }
  all(): FakeElement[] {
    return [this, ...this.children.flatMap((child) => child.all())];
  }
}

class FakeDocument {
  activeElement: FakeElement | null = null;
  createElement = (tag: string) => new FakeElement(tag, this);
}

let browserFake: ReturnType<typeof fakeBrowser>["browser"];
let remove: ReturnType<typeof vi.fn>;
let create: ReturnType<typeof vi.fn>;
let open: ReturnType<typeof old>[];

beforeEach(() => {
  browserFake = fakeBrowser().browser;
  browserFake.permissions.granted.add("tabs");
  remove = vi.fn(async () => {});
  create = vi.fn(async () => {});
  // Tab 1 is the longest unused, so it is listed first.
  open = [1000, 20, 10].map((days, i) =>
    old(i + 1, { title: `T${i + 1}`, lastAccessed: Date.now() - days * DAY }),
  );
  Object.assign(browserFake.tabs, { query: async () => open, remove, create });
  // Routes popup messages to the feature, in the envelope `send` expects.
  const handlers = forgottenTabs.messages as Record<string, (d: unknown, s: object) => unknown>;
  Object.assign(browserFake.runtime, {
    sendMessage: async ({ type, data }: { type: string; data: unknown }) => ({
      ok: true,
      value: await handlers[type](data, {}),
    }),
  });
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

async function popup() {
  const doc = new FakeDocument();
  const root = doc.createElement("div");
  forgottenTabs.popup?.section?.render(root as unknown as HTMLElement);
  await settle();
  const nameOf = (el: FakeElement) => el.attributes["aria-label"] ?? el.textContent;
  const buttons = () =>
    root
      .all()
      .filter((el) => el.tag === "button" && !el.hidden)
      .map(nameOf);
  const button = (name: string) => {
    const found = root.all().find((el) => el.tag === "button" && nameOf(el) === name);
    expect(found, `button "${name}" among ${buttons().join(", ")}`).toBeDefined();
    return found as FakeElement;
  };
  const press = async (name: string, detail = 0) => {
    button(name).click(detail);
    await settle();
  };
  const text = () =>
    root
      .all()
      .filter((el) => !el.hidden)
      .map((el) => el.textContent)
      .join("\n");
  const focused = () => (doc.activeElement ? nameOf(doc.activeElement) : "(body)");
  const input = () => root.all().find((el) => el.tag === "input") as FakeElement;
  return { button, buttons, press, text, focused, input };
}

const url = (id: number) => `https://t${id}.test/`;
const stored = async (name: "keep" | "saved") =>
  (await browserFake.storage.local.get(`forgotten-tabs.${name}`))[`forgotten-tabs.${name}`];

test("saved pages stay listed after the tab is gone, and can be opened and removed", async () => {
  const first = await popup();
  await first.press("Save: T1");
  open = [];
  const ui = await popup();
  await ui.press(`Open: ${url(1)}`);
  expect(create).toHaveBeenCalledWith({ url: url(1) });
  await ui.press(`Remove: ${url(1)}`);
  expect(await stored("saved")).toEqual([]);
  expect(ui.buttons()).toEqual([]);
});

test("only http and https addresses can be opened", async () => {
  await browserFake.storage.local.set({
    "forgotten-tabs.saved": ["javascript:alert(1)", "file:///x", "nonsense", "http://a.test/"],
  });
  open = [];
  const ui = await popup();
  expect(ui.buttons().filter((name) => name.startsWith("Open"))).toEqual(["Open: http://a.test/"]);
  expect(ui.buttons()).toContain("Remove: javascript:alert(1)");
});

test("Keep removes its row in place and moves focus to the next, previous, then the days field", async () => {
  const ui = await popup();
  const last = ui.button("Keep: T3");
  await ui.press("Keep: T2");
  expect(ui.focused()).toBe("Keep: T3");
  expect(ui.button("Keep: T3")).toBe(last);
  await ui.press("Keep: T3");
  expect(ui.focused()).toBe("Keep: T1");
  await ui.press("Keep: T1");
  expect(ui.focused()).toBe("");
  expect(ui.input()).toBeDefined();
  expect(ui.text()).toContain("No forgotten tabs.");
});

test("Save marks every tab with that address and leaves focus on the button", async () => {
  open[1].url = url(1);
  const ui = await popup();
  const save = ui.button("Save: T1");
  await ui.press("Save: T1");
  expect(ui.button("Save: T1")).toBe(save);
  expect(ui.focused()).toBe("Save: T1");
  expect(ui.text()).toContain("T2 (saved)");
  expect(await stored("saved")).toEqual([url(1)]);
});

test("a kept page is listed and can be un-kept, returning its tab in order", async () => {
  const ui = await popup();
  await ui.press("Keep: T1");
  await ui.press(`Stop keeping: ${url(1)}`);
  expect(await stored("keep")).toEqual([]);
  expect(ui.buttons().filter((name) => name.startsWith("Keep:"))).toEqual([
    "Keep: T1",
    "Keep: T2",
    "Keep: T3",
  ]);
});

test.each([
  ["keep", "Keep: T1", "The kept list is full"],
  ["saved", "Save: T1", "The saved list is full"],
] as const)("a full %s list refuses and drops nothing", async (name, action, message) => {
  const full = Array.from({ length: 200 }, (_, i) => `https://x.test/${i}`);
  await browserFake.storage.local.set({ [`forgotten-tabs.${name}`]: full });
  const ui = await popup();
  await ui.press(action);
  expect(await stored(name)).toEqual(full);
  expect(ui.text()).toContain(message);
  expect(ui.button(action)).toBeDefined();
});

test("quick clicks do not lose an address, also after a failed write", async () => {
  const ui = await popup();
  const set = browserFake.storage.local.set;
  browserFake.storage.local.set = async () => {
    browserFake.storage.local.set = set;
    throw new Error("disk full");
  };
  await ui.press("Save: T1");
  expect(ui.text()).toContain("Could not save the page.");
  ui.button("Save: T2").click();
  ui.button("Save: T3").click();
  await settle();
  expect(await stored("saved")).toEqual([url(2), url(3)]);
});

test("Close needs a second, separate press", async () => {
  const ui = await popup();
  await ui.press("Close: T2", 1);
  await ui.press("Close? T2", 2); // the second half of a double-click
  expect(remove).not.toHaveBeenCalled();
  await ui.press("Close? T2", 1);
  expect(remove).toHaveBeenCalledWith(2);
  expect(ui.focused()).toBe("Close: T3");
});

test("a tab with unsaved input is not closed", async () => {
  await browserFake.storage.session.set({ "tab-form-guard:dirty": [2] });
  const ui = await popup();
  await ui.press("Close: T2", 1);
  await ui.press("Close? T2", 1);
  expect(remove).not.toHaveBeenCalled();
  expect(ui.text()).toContain("Kept:");
});

test("a closed tab can be reopened from the section", async () => {
  Object.assign(browserFake, {
    windows: { getAll: async () => [{ id: 1, incognito: false, focused: true }] },
  });
  const ui = await popup();
  await ui.press("Close: T2", 1);
  await ui.press("Close? T2", 1);
  await ui.press("Reopen closed tabs");
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ url: url(2) }));
});

test("leaving the Close button cancels it", async () => {
  const ui = await popup();
  await ui.press("Close: T1");
  ui.button("Keep: T2").focus();
  expect(ui.button("Close: T1").textContent).toBe("Close");
  expect(remove).not.toHaveBeenCalled();
});

test("without the tabs permission it says so and still shows saved pages", async () => {
  await browserFake.storage.local.set({ "forgotten-tabs.saved": [url(9)] });
  browserFake.permissions.granted.clear();
  const ui = await popup();
  expect(ui.text()).toContain("no permission");
  expect(ui.text()).not.toContain("No forgotten tabs.");
  expect(ui.button(`Open: ${url(9)}`)).toBeDefined();
});

test("changing the days updates the list; a wrong value keeps the field", async () => {
  const ui = await popup();
  const input = ui.input();
  input.value = "0";
  input.dispatch("change");
  await settle();
  expect(ui.input()).toBe(input);
  expect(ui.text()).toContain("whole number");
  input.value = "998";
  input.dispatch("change");
  await settle();
  expect(ui.buttons().filter((name) => name.startsWith("Keep:"))).toEqual(["Keep: T1"]);
});
