import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { stubBrowser } from "./fake-browser";

type Listener = (event: unknown) => void;
type El = {
  tagName: string;
  type?: string;
  value?: string;
  defaultValue?: string;
  textContent?: string;
  isContentEditable?: boolean;
  options?: { selected: boolean; defaultSelected: boolean; disabled?: boolean }[];
};

const listeners = new Map<string, Set<Listener>>();
const emit = (type: string, event: object = {}) => {
  for (const listener of [...(listeners.get(type) ?? [])]) listener(event);
};
const target = {
  addEventListener: (type: string, listener: Listener) => {
    listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
  },
  removeEventListener: (type: string, listener: Listener) => {
    listeners.get(type)?.delete(listener);
  },
};

let fields: El[];
let page: { readyState: string; activeElement: El | null };
let sent: boolean[];
let failures: number;
let stopListeners: Listener[];

beforeEach(() => {
  vi.useFakeTimers();
  listeners.clear();
  fields = [];
  sent = [];
  failures = 0;
  stopListeners = [];
  page = { readyState: "complete", activeElement: null };
  vi.stubGlobal("foxtraFormGuard", undefined);
  vi.stubGlobal("window", target);
  vi.stubGlobal("document", {
    ...target,
    get readyState() {
      return page.readyState;
    },
    get activeElement() {
      return page.activeElement;
    },
    querySelectorAll: () => fields,
  });
  stubBrowser({
    runtime: {
      sendMessage: async (message: { data: { dirty: boolean } }) => {
        if (failures-- > 0) throw new Error("not ready");
        sent.push(message.data.dirty);
        return { ok: true };
      },
      onMessage: {
        addListener: (l: Listener) => stopListeners.push(l),
        removeListener: () => {},
      },
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Each call is one injection of the script into the same page. */
const inject = async () => {
  vi.resetModules();
  await import("../src/features/tab-form-guard.content");
};
const wait = () => vi.advanceTimersByTimeAsync(60_000);
const text = (value = "", defaultValue = ""): El => ({
  tagName: "INPUT",
  type: "text",
  value,
  defaultValue,
});

test("reports text that was restored, once the page has loaded", async () => {
  page.readyState = "interactive";
  fields = [text()];
  await inject();
  await wait();
  expect(sent).toEqual([]);
  fields[0].value = "restored";
  emit("pageshow");
  await wait();
  expect(sent).toEqual([true]);
});

test("reports again when the page comes back from the back/forward cache", async () => {
  fields = [text("typed")];
  await inject();
  await wait();
  emit("pageshow", { persisted: true });
  await wait();
  expect(sent).toEqual([true, true]);
  fields[0].value = "";
  emit("pageshow", { persisted: true });
  await wait();
  expect(sent).toEqual([true, true, false]);
});

test("untouched dropdowns, sliders and colour pickers are not unsaved input", async () => {
  const option = (selected: boolean, disabled = false) => ({
    selected,
    defaultSelected: false,
    disabled,
  });
  fields = [
    {
      tagName: "SELECT",
      type: "select-one",
      options: [option(false, true), option(true), option(false)],
    },
    { tagName: "SELECT", type: "select-one", options: [option(false), option(false)] },
    { tagName: "INPUT", type: "range", value: "50", defaultValue: "" },
    { tagName: "INPUT", type: "color", value: "#000000", defaultValue: "" },
    { tagName: "INPUT", type: "color", value: "#ff0000", defaultValue: "#FF0000" },
  ];
  await inject();
  await wait();
  expect(sent).toEqual([]);
});

test("compares contenteditable with its text before the first edit", async () => {
  await inject();
  const editor: El = { tagName: "DIV", isContentEditable: true, textContent: "Regards" };
  fields = [editor]; // Appears late, like a compose window.
  emit("focusin", { target: editor });
  editor.textContent = "Hello. Regards";
  emit("input");
  await wait();
  editor.textContent = "Regards";
  emit("input");
  await wait();
  expect(sent).toEqual([true, false]);
});

test("sees a field whose default follows its value, and an already focused editor", async () => {
  const editor: El = { tagName: "DIV", isContentEditable: true, textContent: "" };
  const controlled = text();
  fields = [editor, controlled];
  page.activeElement = editor;
  await inject();
  editor.textContent = "a";
  emit("input");
  await wait();
  editor.textContent = "";
  emit("focusin", { target: controlled });
  controlled.value = controlled.defaultValue = "b";
  emit("input");
  await wait();
  expect(sent).toEqual([true]);
});

test("retries a failed report without waiting for another edit, a limited number of times", async () => {
  fields = [text("typed")];
  failures = 2;
  await inject();
  await wait();
  expect(sent).toEqual([true]);
  failures = 1000;
  fields[0].value = "";
  emit("input");
  await vi.advanceTimersByTimeAsync(600_000);
  expect(vi.getTimerCount()).toBe(0);
});

test("a second injection adds nothing, and switching off then on works", async () => {
  fields = [text()];
  await inject();
  await inject();
  expect(listeners.get("input")?.size).toBe(1);
  for (const stop of stopListeners) stop({ type: "core/stopped", id: "tab-form-guard" });
  expect(listeners.get("input")?.size).toBe(0);
  fields[0].value = "typed";
  await inject();
  await wait();
  expect(sent).toEqual([true]);
});

test("reports again after loading, in case the background cleared the tab meanwhile", async () => {
  page.readyState = "interactive";
  fields = [text()];
  await inject();
  fields[0].value = "typed early";
  emit("input");
  await wait();
  emit("pageshow");
  await wait();
  expect(sent).toEqual([true, true]);
});

test("a focused button whose label the site changes is not unsaved input", async () => {
  const button: El = { tagName: "INPUT", type: "submit", value: "Send", defaultValue: "Send" };
  fields = [button];
  await inject();
  emit("focusin", { target: button });
  button.value = "Please wait";
  emit("input");
  await wait();
  expect(sent).toEqual([]);
});
