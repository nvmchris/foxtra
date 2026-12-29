import { beforeEach, expect, test, vi } from "vitest";
import { setEnabled } from "../src/core/state";
import { fakeBrowser } from "./fake-browser";

vi.mock("../src/core/features", async () => {
  const { fakeFeature } = await import("./fake-browser");
  const action = (id: string) => ({ id, label: id, run: () => {} });
  return {
    features: [fakeFeature("f", { popup: { actions: ["One", "Two", "Three"].map(action) } })],
  };
});

/** Just enough of the DOM to drive popup.ts itself. */
class FakeElement {
  textContent = "";
  className = "";
  id = "";
  type = "";
  checked = false;
  hidden = false;
  children: FakeElement[] = [];
  attributes: Record<string, string> = {};
  listeners: Record<string, () => unknown> = {};
  constructor(readonly tag: string) {}
  append(...nodes: (FakeElement | string)[]) {
    for (const node of nodes) if (typeof node !== "string") this.children.push(node);
  }
  replaceChildren(...nodes: FakeElement[]) {
    this.children = nodes;
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  addEventListener(type: string, listener: () => unknown) {
    this.listeners[type] = listener;
  }
  focus() {}
}
const all = (el: FakeElement): FakeElement[] => [el, ...el.children.flatMap(all)];
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

async function openPopup() {
  const fake = fakeBrowser();
  await setEnabled("f", true);
  const ids = ["#features", "#message", "#options", "#arrange", "#arrange-toggle"];
  const page = Object.fromEntries(ids.map((id) => [id, new FakeElement(id)]));
  vi.stubGlobal("document", {
    createElement: (tag: string) => new FakeElement(tag),
    querySelector: (id: string) => page[id],
    addEventListener: () => {}, // Keyboard navigation.
    documentElement: {},
    querySelectorAll: () => [], // Static texts.
  });
  await import("../src/popup/popup");
  await tick();
  const toggle = async () => {
    page["#arrange-toggle"].listeners.click?.();
    await tick();
  };
  const find = (root: string, tag: string) => all(page[root]).filter((e) => e.tag === tag);
  const press = (name: string) =>
    find("#arrange", "button")
      .find((e) => e.attributes["aria-label"] === name)
      ?.listeners.click?.();
  const setHidden = (hidden: boolean) => {
    for (let i = 0; i < 3; i++) {
      const box = find("#arrange", "input")[i];
      box.checked = hidden;
      box.listeners.change?.();
    }
  };
  const shown = () => find("#features", "button").map((e) => e.textContent);
  return { fake, page, toggle, find, press, setHidden, shown };
}

beforeEach(() => vi.resetModules());

test("two quick moves leave the latest order in storage, also when the first write is slow", async () => {
  const { fake, toggle, press, shown } = await openPopup();
  await toggle();
  const area = fake.browser.storage.local;
  const set = area.set;
  vi.spyOn(area, "set").mockImplementationOnce(async (items) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    await set(items);
  });
  press("Move down: One");
  press("Move down: One");
  // Leaving at once must still show the latest order.
  await toggle();
  expect(shown()).toEqual(["Two", "Three", "One"]);
  await toggle();
  await toggle();
  expect(shown()).toEqual(["Two", "Three", "One"]);
});

test("all actions can be hidden, and shown again after reopening the view", async () => {
  const { toggle, setHidden, shown, find } = await openPopup();
  await toggle();
  setHidden(true);
  await toggle();
  expect(shown()).toEqual([]);
  await toggle();
  expect(find("#arrange", "input").map((box) => box.checked)).toEqual([true, true, true]);
  setHidden(false);
  await toggle();
  expect(shown()).toEqual(["One", "Two", "Three"]);
});

test("a failed load leaves no old editor behind, and reopening recovers", async () => {
  const { fake, page, toggle, find } = await openPopup();
  await toggle();
  await toggle();
  vi.spyOn(fake.browser.storage.local, "get").mockRejectedValueOnce(new Error("nope"));
  await toggle();
  expect(page["#message"].textContent).toBe("Could not read the settings.");
  expect(find("#arrange", "li")).toEqual([]);
  await toggle();
  await toggle();
  expect(page["#message"].textContent).toBe("");
  expect(find("#arrange", "li")).toHaveLength(3);
});
