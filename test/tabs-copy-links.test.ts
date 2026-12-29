import { afterEach, expect, test, vi } from "vitest";
import { clipboardPayload, tabsCopyLinks } from "../src/features/tabs-copy-links";
import type { LinkItem } from "../src/shared/format-links";
import { stubBrowser } from "./fake-browser";

const docs: LinkItem[] = [
  { title: "Docs <b>", url: "https://a.test/docs" },
  { title: "Blog", url: "http://b.test/" },
];

afterEach(() => vi.unstubAllGlobals());

const action = (id: string) => {
  const found = tabsCopyLinks.popup?.actions?.find((a) => a.id === id);
  if (!found) throw new Error(`no action ${id}`);
  return found;
};

function stubTabs(granted: boolean, tabs: LinkItem[]) {
  const query = vi.fn(async () => tabs);
  stubBrowser({
    permissions: { contains: vi.fn(async () => granted) },
    tabs: { query },
  });
  return query;
}

function stubClipboard() {
  const writeText = vi.fn(async () => {});
  const write = vi.fn(async () => {});
  class FakeClipboardItem {
    constructor(readonly items: Record<string, Blob>) {}
  }
  vi.stubGlobal("navigator", { clipboard: { writeText, write } });
  vi.stubGlobal("ClipboardItem", FakeClipboardItem);
  return { writeText, write };
}

test("text and markdown are one plain string", () => {
  expect(clipboardPayload(docs, "text")).toEqual({
    text: "Docs <b> - https://a.test/docs\nBlog - http://b.test/",
  });
  expect(clipboardPayload(docs, "markdown").text).toBe(
    "- [Docs \\<b\\>](https://a.test/docs)\n- [Blog](http://b.test/)",
  );
});

test("html carries a plain text version next to the html", () => {
  const { text, html } = clipboardPayload(docs, "html");
  expect(text).toBe(clipboardPayload(docs, "text").text);
  expect(html).toContain('<a href="https://a.test/docs">Docs &lt;b&gt;</a>');
  expect(html).not.toContain("<b>");
});

test("available reads only the requested scope and needs the tabs permission", async () => {
  const query = stubTabs(true, docs);
  expect(await action("copy-selected-text").available?.()).toEqual({ ok: true });
  expect(query).toHaveBeenLastCalledWith({ currentWindow: true, highlighted: true });
  await action("copy-window-html").available?.();
  expect(query).toHaveBeenLastCalledWith({ currentWindow: true });
});

test("available says why it cannot copy", async () => {
  stubTabs(false, docs);
  expect(await action("copy-window-text").available?.()).toMatchObject({ ok: false });
  stubTabs(true, []);
  expect(await action("copy-window-text").available?.()).toEqual({
    ok: false,
    reason: "No tabs to copy.",
  });
});

test("run writes to the clipboard synchronously, before any await", async () => {
  stubTabs(true, docs);
  const { writeText } = stubClipboard();
  await action("copy-selected-text").available?.();
  const pending = action("copy-selected-text").run();
  expect(writeText).toHaveBeenCalledWith("Docs <b> - https://a.test/docs\nBlog - http://b.test/");
  await pending;
});

test("html is written with text/plain and text/html", async () => {
  stubTabs(true, docs);
  const { write } = stubClipboard();
  await action("copy-window-html").available?.();
  await action("copy-window-html").run();
  const [[items]] = write.mock.calls as unknown as [[{ items: Record<string, Blob> }[]]];
  const [item] = items as unknown as { items: Record<string, Blob> }[];
  expect(Object.keys(item.items).sort()).toEqual(["text/html", "text/plain"]);
});

test("run without a prior read throws instead of copying nothing", async () => {
  vi.resetModules(); // fresh module state: nothing was read yet
  const { tabsCopyLinks: fresh } = await import("../src/features/tabs-copy-links");
  stubClipboard();
  const run = fresh.popup?.actions?.find((a) => a.id === "copy-window-markdown")?.run;
  expect(() => run?.()).toThrow();
});
