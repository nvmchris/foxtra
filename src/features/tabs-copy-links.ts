import type { Feature } from "../core/feature";
import type { Availability, PopupAction } from "../popup/actions";
import { formatLinks, type LinkFormat, type LinkItem } from "../shared/format-links";

type Scope = "selected" | "window";

const scopes: Record<Scope, { query: Parameters<typeof browser.tabs.query>[0]; label: string }> = {
  selected: { query: { currentWindow: true, highlighted: true }, label: "selected tabs" },
  window: { query: { currentWindow: true }, label: "this window's tabs" },
};
const formatNames: Record<LinkFormat, string> = {
  text: "text",
  markdown: "Markdown",
  html: "HTML",
};

// Filled by `available` when the popup opens. `run` must not await tabs.query, or the
// click's user gesture is gone before the clipboard write.
const copied: Partial<Record<Scope, LinkItem[]>> = {};

async function load(scope: Scope): Promise<Availability> {
  if (!(await browser.permissions.contains({ permissions: ["tabs"] }))) {
    return { ok: false, reason: "Allow tab access for this feature to copy tabs." };
  }
  const tabs = await browser.tabs.query(scopes[scope].query);
  copied[scope] = tabs.map(({ title, url }) => ({ title, url }));
  return copied[scope].length ? { ok: true } : { ok: false, reason: "No tabs to copy." };
}

/** Plain text is always the fallback, so HTML also carries a text/plain item. */
export function clipboardPayload(items: readonly LinkItem[], format: LinkFormat) {
  const text = formatLinks(items, format === "html" ? "text" : format);
  return format === "html" ? { text, html: formatLinks(items, "html") } : { text };
}

function writeClipboard({ text, html }: { text: string; html?: string }): Promise<void> {
  if (html === undefined) return navigator.clipboard.writeText(text);
  return navigator.clipboard.write([
    new ClipboardItem({
      "text/plain": new Blob([text], { type: "text/plain" }),
      "text/html": new Blob([html], { type: "text/html" }),
    }),
  ]);
}

function copy(scope: Scope, format: LinkFormat): Promise<void> {
  const items = copied[scope];
  if (!items) throw new Error("The tabs were not read when the popup opened.");
  return writeClipboard(clipboardPayload(items, format));
}

const actions: PopupAction[] = (["selected", "window"] as const).flatMap((scope) =>
  (["text", "markdown", "html"] as const).map((format) => ({
    id: `copy-${scope}-${format}`,
    label: `Copy ${scopes[scope].label} as ${formatNames[format]}`,
    available: () => load(scope),
    run: () => copy(scope, format),
  })),
);

export const tabsCopyLinks: Feature = {
  id: "tabs-copy-links",
  name: "Copy tabs as links",
  description: "Copy selected tabs or this window's tabs as text, Markdown or HTML from the popup.",
  category: "tabs",
  permissions: ["tabs"],
  start() {},
  stop() {},
  popup: { actions },
};
