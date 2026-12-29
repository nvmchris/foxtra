import type { Feature } from "../core/feature";
import type { Availability, PopupAction } from "../popup/actions";
import { formatLinks, type LinkFormat, type LinkItem } from "../shared/format-links";
import { type MessageKey, t } from "../shared/i18n";

type Scope = "selected" | "window";

const scopes: Record<Scope, Parameters<typeof browser.tabs.query>[0]> = {
  selected: { currentWindow: true, highlighted: true },
  window: { currentWindow: true },
};
const labels: Record<Scope, Record<LinkFormat, MessageKey>> = {
  selected: {
    text: "copySelectedText",
    markdown: "copySelectedMarkdown",
    html: "copySelectedHtml",
  },
  window: { text: "copyWindowText", markdown: "copyWindowMarkdown", html: "copyWindowHtml" },
};

// Filled by `available` when the popup opens. `run` must not await tabs.query, or the
// click's user gesture is gone before the clipboard write.
const copied: Partial<Record<Scope, LinkItem[]>> = {};

async function load(scope: Scope): Promise<Availability> {
  if (!(await browser.permissions.contains({ permissions: ["tabs"] }))) {
    return { ok: false, reason: t("copyNeedsAccess") };
  }
  const tabs = await browser.tabs.query(scopes[scope]);
  copied[scope] = tabs.map(({ title, url }) => ({ title, url }));
  return copied[scope].length ? { ok: true } : { ok: false, reason: t("copyNothing") };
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
  if (!items) throw new Error(t("copyNotRead"));
  return writeClipboard(clipboardPayload(items, format));
}

const actions: PopupAction[] = (["selected", "window"] as const).flatMap((scope) =>
  (["text", "markdown", "html"] as const).map((format) => ({
    id: `copy-${scope}-${format}`,
    get label() {
      return t(labels[scope][format]);
    },
    available: () => load(scope),
    run: () => copy(scope, format),
  })),
);

export const tabsCopyLinks: Feature = {
  id: "tabs-copy-links",
  get name() {
    return t("tabsCopyLinksName");
  },
  get description() {
    return t("tabsCopyLinksDescription");
  },
  category: "tabs",
  permissions: ["tabs"],
  start() {},
  stop() {},
  popup: { actions },
};
