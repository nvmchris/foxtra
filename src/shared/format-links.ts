export type LinkItem = Pick<browser.tabs.Tab, "title" | "url">;
export type LinkFormat = "text" | "markdown" | "html";

const LINE_BREAKS = /[\r\n\u2028\u2029]+/g;
const MARKDOWN_SPECIAL = /[\\`*_[\]<>()#!|~&]/g;
const HTML_SPECIAL = /[&<>"']/g;
const HTML_ENTITY: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

type Entry = { label: string; url: string; href?: string };

// Untrusted input: non-strings count as empty.
function oneLine(value: unknown): string {
  return typeof value === "string" ? value.replace(LINE_BREAKS, " ").trim() : "";
}

// Only http and https become links; any other URL is shown as plain text.
function httpHref(url: string): string | undefined {
  try {
    const { protocol, href } = new URL(url);
    return protocol === "http:" || protocol === "https:" ? href : undefined;
  } catch {
    return undefined;
  }
}

const escapeMarkdown = (s: string) => s.replace(MARKDOWN_SPECIAL, "\\$&");
const escapeHtml = (s: string) => s.replace(HTML_SPECIAL, (c) => HTML_ENTITY[c]);

function entries(items: readonly LinkItem[]): Entry[] {
  return items.flatMap((item) => {
    const url = oneLine(item?.url);
    const label = oneLine(item?.title) || url;
    return label ? [{ label, url, href: httpHref(url) }] : [];
  });
}

/** Formats tabs as text, a Markdown list or an HTML list, with an optional group heading. */
export function formatLinks(
  items: readonly LinkItem[],
  format: LinkFormat,
  heading?: string,
): string {
  const title = oneLine(heading);
  const list = entries(items);

  if (format === "text") {
    const lines = list.map(({ label, url }) =>
      label === url || !url ? label : `${label} - ${url}`,
    );
    return [title, ...lines].filter(Boolean).join("\n");
  }

  if (format === "markdown") {
    const lines = list.map(({ label, href }) =>
      href
        ? `- [${escapeMarkdown(label)}](${href.replace(/\(/g, "%28").replace(/\)/g, "%29")})`
        : `- ${escapeMarkdown(label)}`,
    );
    return [title && `# ${escapeMarkdown(title)}`, lines.join("\n")].filter(Boolean).join("\n\n");
  }

  const lines = list.map(({ label, href }) =>
    href
      ? `<li><a href="${escapeHtml(href)}">${escapeHtml(label)}</a></li>`
      : `<li>${escapeHtml(label)}</li>`,
  );
  return [
    title && `<h1>${escapeHtml(title)}</h1>`,
    lines.length ? `<ul>\n${lines.join("\n")}\n</ul>` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
