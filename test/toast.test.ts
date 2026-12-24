import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setting } from "../src/core/settings";
import { fakeBrowser } from "./fake-browser";

/** Only what the toast uses; there is no DOM in the test environment. */
class FakeElement {
  children: FakeElement[] = [];
  attributes: Record<string, string> = {};
  className = "";
  type = "";
  private text = "";
  private handlers: Record<string, () => void> = {};
  constructor(readonly tag: string) {}
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join("");
  }
  set textContent(value: string) {
    this.text = value;
    this.children = [];
  }
  append(...nodes: FakeElement[]) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: FakeElement[]) {
    this.children = nodes;
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  addEventListener(event: string, handler: () => void) {
    this.handlers[event] = handler;
  }
  fire(event: string) {
    this.handlers[event]?.();
  }
  contains(node: FakeElement | null): boolean {
    return node === this || this.children.some((c) => c.contains(node));
  }
  all(): FakeElement[] {
    return [this, ...this.children.flatMap((c) => c.all())];
  }
}

let main: FakeElement;
let activeElement: FakeElement | null;
let fake: ReturnType<typeof fakeBrowser>;
let toast: typeof import("../src/options/toast");
let undo: typeof import("../src/options/undo");
const delay = setting("a.delay", 5, (v) => typeof v === "number" && v > 0);

const flush = async () => {
  for (let i = 0; i < 100; i++) await Promise.resolve();
};
const region = () => {
  const found = main.all().find((e) => e.attributes.role === "status");
  if (!found) throw new Error("no status region");
  return found;
};
const undoButton = () =>
  region()
    .all()
    .find((e) => e.tag === "button");

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  fake = fakeBrowser();
  activeElement = null;
  main = new FakeElement("main");
  vi.stubGlobal("document", {
    createElement: (tag: string) => new FakeElement(tag),
    get activeElement() {
      return activeElement;
    },
  });
  toast = await import("../src/options/toast");
  undo = await import("../src/options/undo");
  toast.undoToast(main as unknown as HTMLElement);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("the status region exists before any text is shown", async () => {
  expect(region().textContent).toBe("");
  expect(main.children).toContain(region());
});

test("shows the message with an Undo button that reverts the change", async () => {
  const before = region();
  await undo.changeSetting(delay, 7);
  toast.showUndoToast("Setting saved.");
  expect(region()).toBe(before);
  expect(region().textContent).toContain("Setting saved.");
  expect(undoButton()?.textContent).toBe("Undo");

  undoButton()?.fire("click");
  await flush();
  expect(fake.browser.storage.local.data["a.delay"]).toBe(5);
  expect(region()).toBe(before);
  expect(region().textContent).toBe("Change undone.");
  expect(undoButton()).toBeUndefined();
});

test("says so when the value changed elsewhere", async () => {
  await undo.changeSetting(delay, 7);
  await fake.browser.storage.local.set({ "a.delay": 8 });
  toast.showUndoToast("Setting saved.");
  undoButton()?.fire("click");
  await flush();
  expect(region().textContent).toBe("Setting changed elsewhere, undo skipped.");
});

test("hides after eight seconds", async () => {
  toast.showUndoToast("Setting saved.");
  vi.advanceTimersByTime(7_999);
  expect(region().textContent).not.toBe("");
  vi.advanceTimersByTime(1);
  expect(region().textContent).toBe("");
});

test("stays while the Undo button has focus, and hides when focus leaves", async () => {
  toast.showUndoToast("Setting saved.");
  activeElement = undoButton() ?? null;
  vi.advanceTimersByTime(8_000);
  expect(region().textContent).toContain("Setting saved.");

  undoButton()?.fire("focusout");
  expect(region().textContent).toBe("");
});

test("a new message restarts the timer", async () => {
  toast.showUndoToast("First.");
  vi.advanceTimersByTime(6_000);
  toast.showUndoToast("Second.");
  vi.advanceTimersByTime(6_000);
  expect(region().textContent).toContain("Second.");
});
