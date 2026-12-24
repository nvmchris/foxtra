import { expect, test } from "vitest";
import { ageBucket, domainOf, summarize, tabAgeMs } from "../src/features/tab-stats";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = 1_000 * DAY;

test("domainOf returns the host of a normal page", () => {
  expect(domainOf("https://www.example.com/a?b=1")).toBe("www.example.com");
});

test("domainOf keeps the address of an IP host and the port out", () => {
  expect(domainOf("http://127.0.0.1:8080/x")).toBe("127.0.0.1");
});

test("domainOf marks pages without a host as restricted", () => {
  for (const url of ["about:config", "file:///home/x.html", "not a url", "", undefined]) {
    expect(domainOf(url)).toBe("(restricted)");
  }
});

test("tabAgeMs is the time since last access, and unknown without a timestamp", () => {
  expect(tabAgeMs({ lastAccessed: NOW - HOUR }, NOW)).toBe(HOUR);
  expect(tabAgeMs({ lastAccessed: undefined }, NOW)).toBeUndefined();
  expect(tabAgeMs({ lastAccessed: NOW + 5 }, NOW)).toBe(0);
});

test("ageBucket changes exactly at 1 hour, 1 day and 7 days", () => {
  expect(ageBucket(0)).toBe("Under 1 hour");
  expect(ageBucket(HOUR - 1)).toBe("Under 1 hour");
  expect(ageBucket(HOUR)).toBe("1 to 24 hours");
  expect(ageBucket(DAY - 1)).toBe("1 to 24 hours");
  expect(ageBucket(DAY)).toBe("1 to 7 days");
  expect(ageBucket(7 * DAY - 1)).toBe("1 to 7 days");
  expect(ageBucket(7 * DAY)).toBe("Over 7 days");
});

test("summarize counts domains, windows and ages and sorts domains by count", () => {
  const stats = summarize(
    [
      { url: "https://a.test/1", windowId: 10, lastAccessed: NOW - 1000 },
      { url: "https://b.test/1", windowId: 10, lastAccessed: NOW - 2 * DAY },
      { url: "https://a.test/2", windowId: 20, lastAccessed: NOW - 8 * DAY },
      { url: "about:blank", windowId: 20 },
    ],
    NOW,
  );
  expect(stats.total).toBe(4);
  expect(stats.domains).toEqual([
    ["a.test", 2],
    ["(restricted)", 1],
    ["b.test", 1],
  ]);
  expect(stats.windows).toEqual([2, 2]);
  expect(stats.ages).toEqual([
    ["Under 1 hour", 1],
    ["1 to 24 hours", 0],
    ["1 to 7 days", 1],
    ["Over 7 days", 1],
    ["Unknown", 1],
  ]);
});

test("summarize leaves out private tabs", () => {
  const stats = summarize(
    [
      { url: "https://a.test/", windowId: 1, lastAccessed: NOW, incognito: false },
      { url: "https://secret.test/", windowId: 2, lastAccessed: NOW, incognito: true },
    ],
    NOW,
  );
  expect(stats.total).toBe(1);
  expect(stats.domains).toEqual([["a.test", 1]]);
});
