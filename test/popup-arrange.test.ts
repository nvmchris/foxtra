import { expect, test, vi } from "vitest";
import { renderArrange } from "../src/popup/arrange";
import type { Row } from "../src/popup/layout";

/** Just enough of the DOM to drive the editor: elements, attributes, focus and events. */
class FakeElement {
  textContent = "";
  className = "";
  type = "";
  checked = false;
  children: FakeElement[] = [];
  attributes: Record<string, string> = {};
  listeners: Record<string, () => unknown> = {};
  focused = false;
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
  focus() {
    this.focused = true;
  }
}
const doc = { createElement: (tag: string) => new FakeElement(tag) } as unknown as Document;
const all = (el: FakeElement): FakeElement[] => [el, ...el.children.flatMap(all)];
const liveText = (root: FakeElement) =>
  all(root).find((e) => e.attributes["aria-live"])?.textContent;
const rowButtons = (root: FakeElement) =>
  all(root)
    .filter((e) => e.tag === "li")
    .map((li) => li.children.filter((c) => c.tag === "button"));
const checkboxes = (root: FakeElement) => all(root).filter((e) => e.tag === "input");

const rows: Row[] = [
  { key: "a/1", label: "One", hidden: false },
  { key: "a/2", label: "Two", hidden: false },
  { key: "b/1", label: "Three", hidden: true },
];

/** Every save receives its rows here, so each test can check what would be stored. */
function setup(initial = rows) {
  const root = new FakeElement("div");
  const saved: Row[][] = [];
  renderArrange(
    root as unknown as HTMLElement,
    initial,
    async (next) => void saved.push(next),
    doc,
  );
  return { root, saved };
}

test("move down with the keyboard saves the new order, keeps focus on the moved row and announces it", () => {
  const { root, saved } = setup();
  const [, down] = rowButtons(root)[0];
  down.listeners.click?.();
  expect(saved.at(-1)?.map((row) => row.key)).toEqual(["a/2", "a/1", "b/1"]);
  const newRows = rowButtons(root);
  expect(newRows[1][1].focused).toBe(true);
  expect(liveText(root)).toBe("One moved to position 2 of 3.");
});

test("move up on the first row is a no-op that says so", () => {
  const { root, saved } = setup();
  rowButtons(root)[0][0].listeners.click?.();
  expect(saved).toEqual([]);
  expect(liveText(root)).toBe("One is already first.");
});

test("hiding an action keeps its row and saves it as hidden; focus stays on the checkbox", () => {
  const { root, saved } = setup();
  const [first] = checkboxes(root);
  first.checked = true;
  first.listeners.change?.();
  expect(saved.at(-1)?.[0]).toEqual({ key: "a/1", label: "One", hidden: true });
  expect(checkboxes(root)[0].focused).toBe(true);
  expect(liveText(root)).toBe("One hidden.");
});

test("a failed save is announced", async () => {
  const root = new FakeElement("div");
  const save = vi.fn(async () => {
    throw new Error("nope");
  });
  renderArrange(root as unknown as HTMLElement, rows, save, doc);
  rowButtons(root)[1][0].listeners.click?.();
  await vi.waitFor(() => expect(liveText(root)).toBe("The change could not be saved."));
});

test("each Hide checkbox is named after its action", () => {
  const { root } = setup();
  expect(checkboxes(root).map((box) => box.attributes["aria-label"])).toEqual([
    "Hide: One",
    "Hide: Two",
    "Hide: Three",
  ]);
});

test("the live region stays in place while the list is redrawn, and is never display:none", () => {
  const { root } = setup();
  const live = all(root).find((e) => e.attributes["aria-live"]);
  const redraw = vi.spyOn(root, "replaceChildren");
  rowButtons(root)[0][1].listeners.click?.();
  expect(redraw).not.toHaveBeenCalled();
  expect(root.children).toContain(live);
  // popup.css hides an empty .status, and a hidden live region is not announced.
  expect(live?.className).not.toBe("status");
});

test("move down on the last row is a no-op that says so", () => {
  const { root, saved } = setup();
  rowButtons(root)[2][1].listeners.click?.();
  expect(saved).toEqual([]);
  expect(liveText(root)).toBe("Three is already last.");
});
