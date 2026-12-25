import { expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { readStatus, setEnabled } from "../src/core/state";
import { enabledEntries, renderEntries } from "../src/popup/render";
import { fakeBrowser, fakeFeature } from "./fake-browser";

interface Element {
  textContent: string;
  children: Element[];
  listeners: Record<string, () => void>;
  append(...nodes: Element[]): void;
  replaceChildren(...nodes: Element[]): void;
  setAttribute(): void;
  addEventListener(type: string, listener: () => void): void;
}

function element(): Element {
  const el: Element = {
    textContent: "",
    children: [],
    listeners: {},
    append: (...nodes) => void el.children.push(...nodes),
    replaceChildren: (...nodes) => void el.children.splice(0, Infinity, ...nodes),
    setAttribute: () => {},
    addEventListener: (type, listener) => {
      el.listeners[type] = listener;
    },
  };
  return el;
}

test("one click asks for the access at once, and the background starts the feature", async () => {
  const fake = fakeBrowser();
  const start = vi.fn();
  const features = [fakeFeature("f", { origins: ["<all_urls>"], start })];
  await setEnabled("f", true);
  const background = boot(features);
  await background.settled();
  expect(start).not.toHaveBeenCalled();

  const root = element();
  const entries = enabledEntries(features, await readStatus(features));
  const doc = { createElement: element } as unknown as Document;
  renderEntries(root as unknown as HTMLElement, entries, doc, () => {});
  const button = root.children[0].children.find((c) => c.textContent === "Allow access");
  const request = vi.spyOn(fake.browser.permissions, "request");
  // The popup may be gone after this: nothing else from it is needed.
  button?.listeners.click();
  expect(request).toHaveBeenCalledWith({ permissions: [], origins: ["<all_urls>"] });
  await vi.waitFor(() => expect(start).toHaveBeenCalled());
});

test("safe mode offers no access button", async () => {
  fakeBrowser();
  const features = [fakeFeature("f", { permissions: ["tabs"] })];
  await setEnabled("f", true);
  const [entry] = enabledEntries(features, await readStatus(features), true);
  expect(entry.grant).toBeUndefined();
});
