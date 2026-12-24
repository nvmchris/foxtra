import { expect, test } from "vitest";
import { closedTabs } from "../src/features/recently-closed";

const tab = (overrides: Record<string, unknown> = {}) => ({
  sessionId: "tab-1",
  title: "Docs",
  url: "https://example.org/",
  incognito: false,
  ...overrides,
});

test("only normal closed tabs are listed, with title and time", () => {
  const sessions = [
    { lastModified: 1000, tab: tab() as never },
    { lastModified: 2000, tab: tab({ sessionId: "tab-2", incognito: true }) as never },
    { lastModified: 3000, window: { id: 9 } as never },
    { lastModified: 4000, tab: tab({ sessionId: undefined }) as never },
  ];
  expect(closedTabs(sessions)).toEqual([{ sessionId: "tab-1", title: "Docs", time: 1000 }]);
});

test("a tab without a title shows its address", () => {
  const sessions = [{ lastModified: 1, tab: tab({ title: "" }) as never }];
  expect(closedTabs(sessions)[0].title).toBe("https://example.org/");
});
