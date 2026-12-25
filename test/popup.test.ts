import { expect, test, vi } from "vitest";
import type { PopupAction } from "../src/popup/actions";
import { enabledEntries, renderEntries } from "../src/popup/render";
import { fakeFeature } from "./fake-browser";

/** Just enough of the DOM to check what renderEntries builds. */
class FakeElement {
  textContent = "";
  id = "";
  disabled = false;
  children: FakeElement[] = [];
  attributes: Record<string, string> = {};
  listeners: Record<string, () => unknown> = {};
  constructor(readonly tag: string) {}
  append(...nodes: FakeElement[]) {
    this.children.push(...nodes);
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
}
const doc = { createElement: (tag: string) => new FakeElement(tag) } as unknown as Document;
const text = (el: FakeElement): string[] => [el.textContent, ...el.children.flatMap(text)];
const find = (el: FakeElement, pred: (e: FakeElement) => boolean): FakeElement | undefined =>
  pred(el) ? el : el.children.flatMap((c) => [find(c, pred)]).find(Boolean);
const buttonFor = (root: FakeElement, label: string) =>
  find(root, (e) => e.tag === "button" && e.textContent === label) as FakeElement;

/** Lets `available()` and `run()` settle. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const status = (id: string, enabled: boolean) => ({
  id,
  enabled,
  active: enabled,
  missing: { permissions: [], origins: [] },
});

const action = (id: string, parts: Partial<PopupAction> = {}): PopupAction => ({
  id,
  label: `Label ${id}`,
  run: () => {},
  ...parts,
});

test("only enabled features are listed, in registry order", () => {
  const features = [fakeFeature("a", { name: "A" }), fakeFeature("b", { name: "B" })];
  const statuses = [status("a", false), status("b", true)];
  expect(enabledEntries(features, statuses).map((e) => e.name)).toEqual(["B"]);
});

test("a feature with no popup field has no section", () => {
  const features = [fakeFeature("a", { name: "A" })];
  expect(enabledEntries(features, [status("a", true)])[0].section).toBeUndefined();
});

test("actions of disabled features are not offered", () => {
  const run = vi.fn();
  const features = [fakeFeature("a", { popup: { actions: [action("x", { run })] } })];
  const entries = enabledEntries(features, [status("a", false)]);
  expect(entries).toEqual([]);
  expect(run).not.toHaveBeenCalled();
});

test("an action with available() returning ok:false renders disabled with its reason", async () => {
  const run = vi.fn();
  const features = [
    fakeFeature("a", {
      popup: {
        actions: [
          action("x", {
            run,
            available: async () => ({ ok: false, reason: "Open a web page first." }),
          }),
        ],
      },
    }),
  ];
  const root = new FakeElement("ul") as unknown as HTMLElement;
  renderEntries(root, enabledEntries(features, [status("a", true)]), doc, () => {});
  await tick();
  const button = buttonFor(root as unknown as FakeElement, "Label x");
  expect(button.disabled).toBe(true);
  const note = find(
    root as unknown as FakeElement,
    (e) => e.textContent === "Open a web page first.",
  );
  expect(note).toBeDefined();
  expect(button.attributes["aria-describedby"]).toBe(note?.id);
  button.listeners.click?.();
  expect(run).not.toHaveBeenCalled();
});

test("an action whose available() throws is disabled with a generic reason", async () => {
  const features = [
    fakeFeature("a", {
      popup: {
        actions: [
          action("x", {
            available: async () => {
              throw new Error("boom");
            },
          }),
        ],
      },
    }),
  ];
  const root = new FakeElement("ul") as unknown as HTMLElement;
  renderEntries(root, enabledEntries(features, [status("a", true)]), doc, () => {});
  await tick();
  expect(buttonFor(root as unknown as FakeElement, "Label x").disabled).toBe(true);
  expect(text(root as unknown as FakeElement)).toContain(
    "This action cannot be checked right now.",
  );
});

test("an available action runs when clicked, and a second click while it runs is ignored", async () => {
  let finish = () => {};
  const run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  const features = [fakeFeature("a", { popup: { actions: [action("x", { run })] } })];
  const root = new FakeElement("ul") as unknown as HTMLElement;
  renderEntries(root, enabledEntries(features, [status("a", true)]), doc, () => {});
  await tick();
  const button = buttonFor(root as unknown as FakeElement, "Label x");
  button.listeners.click?.();
  button.listeners.click?.();
  expect(run).toHaveBeenCalledTimes(1);
  expect(button.attributes["aria-disabled"]).toBe("true");
  finish();
  await tick();
  expect(button.attributes["aria-disabled"]).toBe("false");
  button.listeners.click?.();
  expect(run).toHaveBeenCalledTimes(2);
});

test("an action that throws shows an error in the popup and is reported", async () => {
  const error = new Error("nope");
  const fail = vi.fn();
  const features = [
    fakeFeature("a", { popup: { actions: [action("x", { run: () => Promise.reject(error) })] } }),
  ];
  const root = new FakeElement("ul") as unknown as HTMLElement;
  renderEntries(root, enabledEntries(features, [status("a", true)]), doc, fail);
  await tick();
  const button = buttonFor(root as unknown as FakeElement, "Label x");
  button.listeners.click?.();
  await tick();
  expect(text(root as unknown as FakeElement)).toContain("Label x failed.");
  expect(fail).toHaveBeenCalledWith("a", "run an action", error);
  expect(button.attributes["aria-disabled"]).toBe("false");
});

test("a section that throws keeps the rest of the list", async () => {
  const fine = {
    title: "Fine",
    render: (el: HTMLElement) => {
      el.textContent = "ok";
    },
  };
  const throwing = {
    title: "Broken",
    render: () => {
      throw new Error("boom");
    },
  };
  const fail = vi.fn();
  const root = new FakeElement("ul") as unknown as HTMLElement;
  renderEntries(
    root,
    [
      { id: "one", name: "One", section: throwing, actions: [] },
      { id: "two", name: "Two", section: fine, actions: [] },
    ],
    doc,
    fail,
  );
  const shown = text(root as unknown as FakeElement);
  expect(shown).toContain("Two");
  expect(shown).toContain("ok");
  expect(shown).toContain("This section could not be shown.");
  expect(shown).toContain("One");
  expect(fail).toHaveBeenCalledTimes(1);
});

test("section text is set as text, never as markup", () => {
  const root = new FakeElement("ul") as unknown as HTMLElement;
  renderEntries(
    root,
    [
      {
        id: "x",
        name: "<img src=x>",
        section: {
          title: "<b>",
          render: (el) => {
            el.textContent = "<i>";
          },
        },
        actions: [],
      },
    ],
    doc,
    () => {},
  );
  expect(text(root as unknown as FakeElement)).toEqual(["", "", "<img src=x>", "<b>", "<i>"]);
});
