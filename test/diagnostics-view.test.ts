import { beforeEach, expect, test, vi } from "vitest";
import type { Feature } from "../src/core/feature";
import { setEnabled } from "../src/core/state";
import { fakeBrowser, fakeFeature } from "./fake-browser";

const features = vi.hoisted(() => [] as Feature[]);
vi.mock("../src/core/features", () => ({ features }));

/** Only what the diagnostics section uses. */
class FakeElement {
  children: FakeElement[] = [];
  id = "";
  htmlFor = "";
  type = "";
  value = "";
  readOnly = false;
  rows = 0;
  spellcheck = true;
  attributes: Record<string, string> = {};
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
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  addEventListener(event: string, handler: () => void) {
    this.handlers[event] = handler;
  }
  fire(event: string) {
    this.handlers[event]?.();
  }
  all(): FakeElement[] {
    return [this, ...this.children.flatMap((c) => c.all())];
  }
}

let main: FakeElement;
let activeElement: FakeElement | null;
let fake: ReturnType<typeof fakeBrowser>;
let writeText: ReturnType<typeof vi.fn>;

const flush = () => new Promise((resolve) => setTimeout(resolve));
const find = (match: (e: FakeElement) => boolean) => {
  const found = main.all().find(match);
  if (!found) throw new Error("element not found");
  return found;
};
const box = () => find((e) => e.id === "diagnostics-report");
const button = () => find((e) => e.tag === "button");
const statuses = () =>
  main
    .all()
    .filter((e) => e.attributes.role === "status")
    .map((e) => e.textContent);

async function open() {
  const { diagnostics } = await import("../src/options/diagnostics-view");
  diagnostics(main as unknown as HTMLElement);
  await flush();
}

beforeEach(() => {
  vi.resetModules();
  features.splice(0, features.length, fakeFeature("a", { name: "Alpha" }));
  fake = fakeBrowser();
  activeElement = null;
  main = new FakeElement("main");
  writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { userAgent: "Firefox/140.0", clipboard: { writeText } });
  vi.stubGlobal("document", {
    createElement: (tag: string) => new FakeElement(tag),
    get activeElement() {
      return activeElement;
    },
  });
});

test("the box shows version, enabled features and the empty error state", async () => {
  await setEnabled("a", true);
  await open();
  expect(box().readOnly).toBe(true);
  expect(box().value).toContain('"extension": "2.0.0"');
  expect(box().value).toContain('"name": "Alpha"');
  expect(find((e) => e.tag === "p" && e.textContent === "No recent errors.")).toBeDefined();
});

test("copy writes exactly the text in the box", async () => {
  await open();
  button().fire("click");
  await flush();
  expect(writeText).toHaveBeenCalledWith(box().value);
  expect(statuses()).toContain("Copied.");
});

test("errors with private text are not shown, and a copy failure is announced", async () => {
  await fake.browser.storage.local.set({
    "core.errors": [
      { feature: "a", time: 1, name: "TypeError", action: "loading https://bank.example/login" },
      { feature: "a", time: 2, name: "TypeError", action: "options page: switch on" },
    ],
  });
  writeText.mockRejectedValueOnce(new Error("denied"));
  await open();
  expect(box().value).not.toContain("bank.example");
  expect(box().value).toContain("options page: switch on");
  button().fire("click");
  await flush();
  expect(statuses()).toContain("Could not copy. Select the text in the box and copy it yourself.");
});

test("the box is not replaced while it has focus, and catches up on blur", async () => {
  await open();
  activeElement = box();
  await setEnabled("a", true);
  await flush();
  expect(box().value).toContain('"features": []');
  activeElement = null;
  box().fire("blur");
  await flush();
  expect(box().value).toContain('"name": "Alpha"');
});
