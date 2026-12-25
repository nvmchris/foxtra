import { expect, test } from "vitest";
import { formatLinks, type LinkItem } from "../src/shared/format-links";

const docs: LinkItem[] = [
  { title: "Docs", url: "https://a.test/docs" },
  { title: "Blog", url: "http://b.test/" },
];

test("plain text lists title and url per line", () => {
  expect(formatLinks(docs, "text")).toBe("Docs - https://a.test/docs\nBlog - http://b.test/");
});

test("markdown lists links", () => {
  expect(formatLinks(docs, "markdown")).toBe(
    "- [Docs](https://a.test/docs)\n- [Blog](http://b.test/)",
  );
});

test("html lists anchors", () => {
  expect(formatLinks(docs, "html")).toBe(
    '<ul>\n<li><a href="https://a.test/docs">Docs</a></li>\n<li><a href="http://b.test/">Blog</a></li>\n</ul>',
  );
});

test("empty input gives empty output, or only the heading", () => {
  for (const format of ["text", "markdown", "html"] as const) {
    expect(formatLinks([], format)).toBe("");
  }
  expect(formatLinks([], "text", "Work")).toBe("Work");
  expect(formatLinks([], "markdown", "Work")).toBe("# Work");
  expect(formatLinks([], "html", "Work")).toBe("<h1>Work</h1>");
});

test("heading names the group in every format", () => {
  const one: LinkItem[] = [{ title: "A", url: "https://a.test/" }];
  expect(formatLinks(one, "text", "Work")).toBe("Work\nA - https://a.test/");
  expect(formatLinks(one, "markdown", "Work")).toBe("# Work\n\n- [A](https://a.test/)");
  expect(formatLinks(one, "html", "Work")).toBe(
    '<h1>Work</h1>\n<ul>\n<li><a href="https://a.test/">A</a></li>\n</ul>',
  );
});

test("markdown escapes special characters in titles", () => {
  const hostile: LinkItem[] = [
    { title: "a [b](c) *d* _e_ `f` \\ #1 <x> & ! | ~", url: "https://a.test/" },
  ];
  expect(formatLinks(hostile, "markdown")).toBe(
    String.raw`- [a \[b\]\(c\) \*d\* \_e\_ \`f\` \\ \#1 \<x\> \& \! \| \~](https://a.test/)`,
  );
});

test("markdown encodes parentheses in the url destination", () => {
  expect(formatLinks([{ title: "X", url: "https://a.test/x(y)z" }], "markdown")).toBe(
    "- [X](https://a.test/x%28y%29z)",
  );
});

test("html escapes titles and urls", () => {
  const hostile: LinkItem[] = [
    {
      title: `<img src=x onerror=alert(1)> & "q" 'a'`,
      url: `https://a.test/?q="x"&y='z'`,
    },
  ];
  expect(formatLinks(hostile, "html")).toBe(
    '<ul>\n<li><a href="https://a.test/?q=%22x%22&amp;y=%27z%27">' +
      "&lt;img src=x onerror=alert(1)&gt; &amp; &quot;q&quot; &#39;a&#39;" +
      "</a></li>\n</ul>",
  );
});

test("heading is escaped in html and markdown", () => {
  expect(formatLinks([], "html", "<b>Team</b>")).toBe("<h1>&lt;b&gt;Team&lt;/b&gt;</h1>");
  expect(formatLinks([], "markdown", "*Team*")).toBe("# \\*Team\\*");
});

test("non-http urls never become links", () => {
  const unsafe: LinkItem[] = [
    { title: "X", url: "javascript:alert(1)" },
    { title: "Y", url: "  JaVaScRiPt:alert(2)" },
    { title: "Z", url: "data:text/html,<script>" },
    { title: "W", url: "file:///etc/passwd" },
    { title: "V", url: "about:blank" },
  ];
  expect(formatLinks(unsafe, "markdown")).toBe("- X\n- Y\n- Z\n- W\n- V");
  const html = formatLinks(unsafe, "html");
  expect(html).toBe("<ul>\n<li>X</li>\n<li>Y</li>\n<li>Z</li>\n<li>W</li>\n<li>V</li>\n</ul>");
  expect(html).not.toMatch(/href/i);
});

test("invalid urls do not throw and are shown as text", () => {
  const bad: LinkItem[] = [
    { title: "Bad", url: "not a url" },
    { title: "Bad2", url: "http://" },
  ];
  expect(formatLinks(bad, "markdown")).toBe("- Bad\n- Bad2");
  expect(formatLinks(bad, "html")).toBe("<ul>\n<li>Bad</li>\n<li>Bad2</li>\n</ul>");
});

test("line breaks in titles and headings collapse to spaces", () => {
  const broken: LinkItem[] = [
    { title: "line one\r\nline two\nthree\u2028four\rfive", url: "https://a.test/" },
  ];
  expect(formatLinks(broken, "text")).toBe("line one line two three four five - https://a.test/");
  expect(formatLinks(broken, "markdown")).toBe(
    "- [line one line two three four five](https://a.test/)",
  );
  expect(formatLinks([], "text", "Group\nName")).toBe("Group Name");
});

test("empty or blank title falls back to the url", () => {
  expect(formatLinks([{ title: "", url: "https://a.test/p" }], "text")).toBe("https://a.test/p");
  expect(formatLinks([{ title: "  \n ", url: "https://a.test/p" }], "markdown")).toBe(
    "- [https://a.test/p](https://a.test/p)",
  );
  expect(formatLinks([{ title: "", url: "https://a.test/p" }], "html")).toBe(
    '<ul>\n<li><a href="https://a.test/p">https://a.test/p</a></li>\n</ul>',
  );
});

test("missing or non-string fields do not throw and empty items are skipped", () => {
  const odd = [
    {},
    { title: 42, url: "https://a.test/" },
    { title: "  ", url: "" },
  ] as unknown as LinkItem[];
  expect(formatLinks(odd, "text")).toBe("https://a.test/");
});

test("input is not mutated", () => {
  const items: LinkItem[] = [{ title: "A\nB", url: "https://a.test/" }];
  const before = structuredClone(items);
  formatLinks(items, "html", "Group");
  expect(items).toEqual(before);
});
