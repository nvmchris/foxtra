import { afterEach, expect, test, vi } from "vitest";
import { onFeatureStopped } from "../src/core/content";
import type { Feature, Handler } from "../src/core/feature";
import { createRuntime } from "../src/core/runtime";
import { hasUnsavedInput } from "../src/features/tab-form-guard.content";
import { tabSearch } from "../src/features/tab-search";
import * as registry from "../src/registry";
import { formatLinks } from "../src/shared/format-links";
import { parseSession, planRestore } from "../src/shared/session-snapshot";
import { searchItems } from "../src/shared/text-search";
import { fakeBrowser, fakeFeature } from "./fake-browser";

/** What a page can put into its title, address and form, or a broken script into a message. */

const features = Object.values(registry) as Feature[];
const SCRIPT = '<img src=x onerror="alert(1)"></li><script>alert(2)</script>';
const BIDI = "evil\u202Egnp.exe\u0000\u0007\u200B";
const HUGE = "a".repeat(200_000);
const BAD_URLS = [
  "javascript:alert(1)",
  "JaVaScRiPt:alert(1)",
  " javascript:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "vbscript:x",
  "file:///etc/passwd",
  "about:config",
  "moz-extension://other/page.html",
  "http://[broken",
  "",
];

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("copied links never turn hostile text into markup or a script link", () => {
  const items = BAD_URLS.map((url) => ({ url, title: `${SCRIPT} ${BIDI}` }));
  const html = formatLinks(items, "html", SCRIPT);
  expect(html).not.toMatch(/<script|<img|<a /i);
  const markdown = formatLinks(items, "markdown", SCRIPT);
  expect(markdown).not.toContain("](");
  expect(markdown).not.toMatch(/(?<!\\)</);
  // A quote in an address cannot leave the attribute.
  const quoted = formatLinks([{ url: 'https://a.test/"onmouseover="x', title: "a" }], "html");
  expect(quoted).toContain('href="https://a.test/%22onmouseover=%22x"');
});

test("a saved session opens web pages only, whatever was stored", () => {
  const session = parseSession({
    version: 1,
    windows: [
      null,
      { tabs: "no" },
      {
        groups: [{ title: 5, color: "url(x)" }],
        tabs: [...BAD_URLS.map((url) => ({ url, title: SCRIPT, group: 1e9 })), 7, { url: {} }],
      },
    ],
  });
  const plan = planRestore(session as NonNullable<typeof session>);
  expect(plan.windows).toEqual([]);
  expect(plan.skipped).toHaveLength(BAD_URLS.length + 1);
});

test("searching a huge title stays fast", () => {
  const start = performance.now();
  const items = Array.from({ length: 5 }, () => `${HUGE.repeat(5)} github repositorysearch`);
  expect(searchItems(items, "gtihubrepositorysearch gtihub", (item) => [item])).toBeDefined();
  expect(performance.now() - start).toBeLessThan(1000);
});

/** Records what a section builds; it has no way to parse markup. */
class Node {
  children: Node[] = [];
  textContent = "";
  value = "";
  handlers = new Map<string, () => void>();
  constructor(
    readonly tag: string,
    readonly created: string[],
  ) {}
  get ownerDocument() {
    return {
      createElement: (tag: string) => {
        this.created.push(tag);
        return new Node(tag, this.created);
      },
    };
  }
  replaceChildren(...nodes: Node[]) {
    this.children = nodes;
  }
  append(...nodes: Node[]) {
    this.children.push(...nodes);
  }
  setAttribute() {}
  removeAttribute() {}
  scrollIntoView() {}
  addEventListener(type: string, handler: () => void) {
    this.handlers.set(type, handler);
  }
}

test("tab search shows hostile titles and addresses as plain text", async () => {
  vi.useFakeTimers();
  const { browser } = fakeBrowser();
  browser.permissions.granted.add("tabs");
  const tab = { id: 1, windowId: 1, title: `${SCRIPT}${BIDI}`, url: BAD_URLS[3] };
  browser.tabs.query = async () => [tab];
  Object.assign(browser, { windows: { getAll: async () => [{ id: 1 }] } });
  const created: string[] = [];
  const root = new Node("div", created);
  tabSearch.popup?.section?.render(root as unknown as HTMLElement);
  const [, input, list] = root.children;
  input.value = "script";
  input.handlers.get("input")?.();
  await vi.runAllTimersAsync();
  expect(list.children[0].children.map((c) => c.textContent)).toEqual([tab.title, tab.url]);
  expect(new Set(created)).toEqual(new Set(["label", "input", "ul", "p", "li", "span"]));
});

/** Calls `message` as if a content script in tab 1 had sent it. */
const fromPage = async (message: unknown) => {
  // Without their listeners, which need more of the browser than routing does.
  const runtime = createRuntime(features.map(({ id, messages }) => fakeFeature(id, { messages })));
  return runtime.onMessage(message, { tab: { id: 1 } } as browser.runtime.MessageSender);
};

const handlers = features.flatMap((feature) =>
  Object.entries((feature.messages ?? {}) as Record<string, Handler>),
);

test.each(handlers.filter(([type]) => type !== "tab-form-guard/dirty"))(
  "a content script cannot send %s",
  async (_type, handler) => {
    fakeBrowser();
    const data = { windowId: 1, by: "title", tabId: 1, groupId: 1, id: 1, ids: [1], wakeAt: 0 };
    const sender = { tab: { id: 1 } };
    await expect((async () => handler(data, sender))()).rejects.toThrow(/Only extension pages/);
  },
);

test.each([
  null,
  undefined,
  7,
  "tab-sort/sort",
  [],
  {},
  { type: 5 },
  { type: "__proto__" },
  { type: "constructor" },
  { type: "toString", data: {} },
  { type: HUGE },
])("a malformed message is refused (%#)", async (message) => {
  fakeBrowser();
  expect(await fromPage(message)).toMatchObject({ ok: false });
});

test("form reports count for the sending tab only, and malformed ones are dropped", async () => {
  const { browser } = fakeBrowser();
  const dirty = features.find((f) => f.id === "tab-form-guard")?.messages;
  const handler = (dirty as Record<string, Handler>)["tab-form-guard/dirty"];
  for (const data of [null, undefined, "yes", {}, { dirty: "true" }, { dirty: 1 }]) {
    await handler(data, { tab: { id: 1 } });
  }
  await handler({ dirty: true }, {});
  expect(browser.storage.session.data).toEqual({});
  await handler({ dirty: true, tabId: 99 }, { tab: { id: 1 } });
  expect(browser.storage.session.data).toEqual({ "tab-form-guard:dirty": [1] });
});

test("a content script ignores malformed messages", () => {
  const { browser } = fakeBrowser();
  const cleanup = vi.fn();
  onFeatureStopped("a", cleanup);
  for (const message of [null, undefined, 1, "a", [], {}, { type: "core/stopped" }, { id: "a" }]) {
    browser.runtime.onMessage.emit(message, {});
  }
  expect(cleanup).not.toHaveBeenCalled();
});

test("broken or hostile form markup is read without failing", () => {
  const fields = [
    { tagName: "INPUT" },
    { tagName: "SELECT" },
    { tagName: "SELECT", type: "select-one", options: [] },
    { tagName: "DIV", isContentEditable: true, textContent: null },
    { tagName: "" },
  ];
  expect(hasUnsavedInput(fields)).toBe(false);
  expect(hasUnsavedInput([{ tagName: "TEXTAREA", value: HUGE, defaultValue: "" }])).toBe(true);
});
