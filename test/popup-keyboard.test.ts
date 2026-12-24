import { expect, test } from "vitest";
import { initKeyboardNavigation, nextIndex } from "../src/popup/keyboard";

test("arrow down and up move through items and wrap at both ends", () => {
  expect(nextIndex("ArrowDown", 0, 3)).toBe(1);
  expect(nextIndex("ArrowDown", 2, 3)).toBe(0);
  expect(nextIndex("ArrowUp", 1, 3)).toBe(0);
  expect(nextIndex("ArrowUp", 0, 3)).toBe(2);
});

test("with no item focused, arrow down goes to the first and arrow up to the last", () => {
  expect(nextIndex("ArrowDown", -1, 3)).toBe(0);
  expect(nextIndex("ArrowUp", -1, 3)).toBe(2);
});

test("other keys and an empty popup give no index", () => {
  expect(nextIndex("Enter", 0, 3)).toBeNull();
  expect(nextIndex("Tab", 0, 3)).toBeNull();
  expect(nextIndex("ArrowDown", 0, 0)).toBeNull();
});

/** Just enough of the DOM for the key handler: one document with a list of items and an active element. */
class FakeItem {
  focused = 0;
  hidden = false;
  constructor(readonly tag = "button") {}
  matches(selector: string) {
    return selector.includes(this.tag);
  }
  closest() {
    return this.hidden ? this : null;
  }
  focus() {
    this.focused++;
  }
}

function setup(items: FakeItem[], active: unknown) {
  let listener: (event: unknown) => void = () => {};
  const doc = {
    activeElement: active,
    addEventListener: (_type: string, fn: (event: unknown) => void) => (listener = fn),
    querySelectorAll: () => items,
  };
  initKeyboardNavigation(doc as unknown as Document);
  const press = (key: string, extra: Record<string, boolean> = {}) => {
    const event = {
      key,
      preventDefault: () => (event.defaultPrevented = true),
      defaultPrevented: false,
      ...extra,
    };
    listener(event);
    return event;
  };
  return { press };
}

test("arrow keys move focus to the next item, including items added later", () => {
  const first = new FakeItem();
  const second = new FakeItem();
  const items = [first];
  const { press } = setup(items, first);
  items.push(second);
  const event = press("ArrowDown");
  expect(second.focused).toBe(1);
  expect(event.defaultPrevented).toBe(true);
});

test("hidden items are skipped", () => {
  const first = new FakeItem();
  const hidden = new FakeItem();
  hidden.hidden = true;
  const last = new FakeItem();
  const { press } = setup([first, hidden, last], first);
  press("ArrowDown");
  expect(last.focused).toBe(1);
});

test("text fields keep the arrow keys", () => {
  const field = new FakeItem("input");
  const other = new FakeItem();
  const { press } = setup([field, other], field);
  const event = press("ArrowDown");
  expect(other.focused).toBe(0);
  expect(event.defaultPrevented).toBe(false);
});

test("Enter, Tab and modified arrow keys are left alone", () => {
  const first = new FakeItem();
  const second = new FakeItem();
  const { press } = setup([first, second], first);
  press("Enter");
  press("Tab");
  press("ArrowDown", { altKey: true });
  expect(second.focused).toBe(0);
});

test("arrow keys move on from a checkbox", () => {
  const box = new FakeItem("input[type=checkbox]");
  box.matches = () => false; // The text field selector excludes checkboxes.
  const next = new FakeItem();
  const { press } = setup([box, next], box);
  press("ArrowDown");
  expect(next.focused).toBe(1);
});
