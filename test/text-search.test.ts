import { describe, expect, test } from "vitest";
import { searchItems } from "../src/shared/text-search";

type Row = { title: string; url: string };
const fields = (row: Row) => [row.title, row.url];
const titles = (rows: Row[]) => rows.map((row) => row.title);

describe("searchItems", () => {
  const rows: Row[] = [
    { title: "GitHub", url: "https://github.com/nvmchris/foxtra" },
    { title: "Café menu", url: "https://example.org/menu" },
    { title: "Inbox", url: "https://mail.example.com/" },
  ];

  test("empty or blank query returns every item in original order", () => {
    expect(searchItems(rows, "", fields)).toEqual(rows);
    expect(searchItems(rows, "   ", fields)).toEqual(rows);
  });

  test("returns a new array and does not mutate the input", () => {
    const copy = structuredClone(rows);
    const result = searchItems(rows, "git", fields);
    expect(result).not.toBe(rows);
    expect(rows).toEqual(copy);
  });

  test("empty item list returns an empty array", () => {
    expect(searchItems([] as Row[], "git", fields)).toEqual([]);
  });

  test("a query that is only accents folds to nothing and matches nothing", () => {
    expect(searchItems(rows, "\u0301", fields)).toEqual([]);
    expect(searchItems(rows, " \u0301 ", fields)).toEqual([]);
  });

  test("is case and accent insensitive", () => {
    expect(titles(searchItems(rows, "GITHUB", fields))).toEqual(["GitHub"]);
    expect(titles(searchItems(rows, "cafe", fields))).toEqual(["Café menu"]);
    expect(titles(searchItems(rows, "CAFÉ", fields))).toEqual(["Café menu"]);
  });

  test("every word must match, in any field", () => {
    expect(titles(searchItems(rows, "github foxtra", fields))).toEqual(["GitHub"]);
    expect(titles(searchItems(rows, "github menu", fields))).toEqual([]);
    expect(titles(searchItems(rows, "  mail   example ", fields))).toEqual(["Inbox"]);
  });

  test("title matches rank before URL matches", () => {
    const pair: Row[] = [
      { title: "Other", url: "https://docs.example.com/" },
      { title: "Docs", url: "https://example.com/" },
    ];
    expect(titles(searchItems(pair, "docs", fields))).toEqual(["Docs", "Other"]);
  });

  test("word start ranks before a match in the middle of a word", () => {
    const pair: Row[] = [
      { title: "github", url: "a" },
      { title: "hub notes", url: "b" },
    ];
    expect(titles(searchItems(pair, "hub", fields))).toEqual(["hub notes", "github"]);
  });

  test("ties keep the original order", () => {
    const same: Row[] = [
      { title: "Alpha news", url: "x" },
      { title: "Beta news", url: "y" },
      { title: "Gamma news", url: "z" },
    ];
    expect(titles(searchItems(same, "news", fields))).toEqual([
      "Alpha news",
      "Beta news",
      "Gamma news",
    ]);
  });

  test("typo tolerance finds a transposed word", () => {
    expect(titles(searchItems(rows, "gtihub", fields))).toEqual(["GitHub"]);
  });

  test("typo tolerance is off for short words", () => {
    const short: Row[] = [{ title: "dog", url: "x" }];
    expect(searchItems(short, "cot", fields)).toEqual([]);
  });

  test("typo matches are used only for a word that matches nothing literally", () => {
    const pair: Row[] = [
      { title: "Dogs", url: "a" },
      { title: "Docs", url: "b" },
      { title: "Email", url: "c" },
      { title: "Gmail", url: "d" },
    ];
    expect(titles(searchItems(pair, "docs", fields))).toEqual(["Docs"]);
    expect(titles(searchItems(pair, "gmail", fields))).toEqual(["Gmail"]);
    expect(titles(searchItems(pair, "gmial", fields))).toEqual(["Gmail"]);
  });

  test("a word with no close match excludes the item", () => {
    expect(searchItems(rows, "xyzzy", fields)).toEqual([]);
  });

  test("query is plain text, not a regular expression", () => {
    const special: Row[] = [
      { title: "c++ guide", url: "x" },
      { title: "notes (draft)", url: "y" },
    ];
    expect(titles(searchItems(special, "c++", fields))).toEqual(["c++ guide"]);
    expect(titles(searchItems(special, "(draft", fields))).toEqual(["notes (draft)"]);
    expect(() => searchItems(special, "[*", fields)).not.toThrow();
  });

  test("invalid field values are ignored and never throw", () => {
    const broken = [
      { title: undefined, url: null },
      { title: 42, url: "not a url at all" },
    ] as unknown as Row[];
    expect(searchItems(broken, "url", fields)).toHaveLength(1);
    expect(searchItems(broken, "github", fields)).toEqual([]);
  });

  test("an item with no fields never matches a non-empty query", () => {
    expect(searchItems([{ title: "x", url: "y" }], "x", () => [])).toEqual([]);
  });

  test("indexes 1000 rows and returns the matching ones", () => {
    const many: Row[] = Array.from({ length: 1000 }, (_, i) => ({
      title: `Tab ${i}`,
      url: `https://site${i}.example.com/page`,
    }));
    many.push({ title: "GitHub", url: "https://github.com/" });
    expect(titles(searchItems(many, "github", fields))).toEqual(["GitHub"]);
    expect(searchItems(many, "tab", fields)).toHaveLength(1000);
  });
});
