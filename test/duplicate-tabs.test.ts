import { describe, expect, test } from "vitest";
import {
  chooseTabToKeep,
  copiesToClose,
  type DuplicateTab,
  findDuplicateGroups,
  findExistingDuplicate,
  normalizeUrl,
} from "../src/shared/duplicate-tabs";

const KEEP_FRAGMENT = { ignoreFragment: false };
const IGNORE_FRAGMENT = { ignoreFragment: true };

function tab(overrides: Partial<DuplicateTab> & { id: number }): DuplicateTab {
  return {
    url: "https://example.com/",
    cookieStoreId: "firefox-default",
    pinned: false,
    windowId: 1,
    index: 0,
    incognito: false,
    ...overrides,
  };
}

describe("normalizeUrl", () => {
  test("keeps the fragment when it is not ignored", () => {
    expect(normalizeUrl("https://example.com/a#top", false)).toBe("https://example.com/a#top");
  });

  test("strips the fragment when ignored", () => {
    expect(normalizeUrl("https://example.com/a#top", true)).toBe("https://example.com/a");
  });

  test("lowercases the host so case does not split duplicates", () => {
    expect(normalizeUrl("https://EXAMPLE.com/a", false)).toBe("https://example.com/a");
  });

  test("returns null for blank, new tab and non-web pages", () => {
    expect(normalizeUrl("about:blank", false)).toBeNull();
    expect(normalizeUrl("about:newtab", false)).toBeNull();
    expect(normalizeUrl("file:///tmp/a.html", false)).toBeNull();
    expect(normalizeUrl("moz-extension://abc/page.html", false)).toBeNull();
  });

  test("returns null for invalid or missing values without throwing", () => {
    expect(normalizeUrl("not a url", false)).toBeNull();
    expect(normalizeUrl("", false)).toBeNull();
    expect(normalizeUrl(undefined, false)).toBeNull();
    expect(normalizeUrl(42, false)).toBeNull();
  });
});

describe("findDuplicateGroups", () => {
  test("returns nothing for empty input", () => {
    expect(findDuplicateGroups([], KEEP_FRAGMENT)).toEqual([]);
  });

  test("lists the same URL across windows as one group", () => {
    const a = tab({ id: 1, windowId: 1 });
    const b = tab({ id: 2, windowId: 2 });
    expect(findDuplicateGroups([a, b], KEEP_FRAGMENT)).toEqual([[a, b]]);
  });

  test("does not show single-tab groups", () => {
    expect(findDuplicateGroups([tab({ id: 1 })], KEEP_FRAGMENT)).toEqual([]);
  });

  test("groups URLs that differ only by fragment when fragments are ignored", () => {
    const a = tab({ id: 1, url: "https://example.com/a#x" });
    const b = tab({ id: 2, url: "https://example.com/a#y" });
    expect(findDuplicateGroups([a, b], IGNORE_FRAGMENT)).toEqual([[a, b]]);
    expect(findDuplicateGroups([a, b], KEEP_FRAGMENT)).toEqual([]);
  });

  test("never groups tabs in different containers", () => {
    const a = tab({ id: 1, cookieStoreId: "firefox-container-1" });
    const b = tab({ id: 2, cookieStoreId: "firefox-container-2" });
    expect(findDuplicateGroups([a, b], KEEP_FRAGMENT)).toEqual([]);
  });

  test("never groups a private tab with a normal tab", () => {
    const normal = tab({ id: 1 });
    const priv = tab({ id: 2, incognito: true });
    expect(findDuplicateGroups([normal, priv], KEEP_FRAGMENT)).toEqual([]);
  });

  test("skips blank and invalid tabs instead of grouping them", () => {
    const tabs = [
      tab({ id: 1, url: "about:blank" }),
      tab({ id: 2, url: "about:blank" }),
      tab({ id: 3, url: undefined }),
      tab({ id: 4, url: undefined }),
    ];
    expect(findDuplicateGroups(tabs, KEEP_FRAGMENT)).toEqual([]);
  });

  test("does not mutate the input array", () => {
    const tabs = [tab({ id: 1 }), tab({ id: 2 })];
    const snapshot = [...tabs];
    findDuplicateGroups(tabs, KEEP_FRAGMENT);
    expect(tabs).toEqual(snapshot);
  });
});

describe("chooseTabToKeep", () => {
  test("keeps the first pinned tab when there is one", () => {
    const first = tab({ id: 1 });
    const pinned = tab({ id: 2, pinned: true });
    expect(chooseTabToKeep([first, pinned])).toBe(pinned);
  });

  test("keeps the first tab when nothing is pinned", () => {
    const first = tab({ id: 1 });
    const second = tab({ id: 2 });
    expect(chooseTabToKeep([first, second])).toBe(first);
  });

  test("returns undefined for an empty group", () => {
    expect(chooseTabToKeep([])).toBeUndefined();
  });
});

describe("copiesToClose", () => {
  test("returns every copy except the kept one", () => {
    const keep = tab({ id: 1 });
    const extra = tab({ id: 2 });
    expect(copiesToClose([keep, extra])).toEqual([extra]);
  });

  test("never includes a pinned tab, even when pinned copies are several", () => {
    const plain = tab({ id: 1 });
    const pinnedA = tab({ id: 2, pinned: true });
    const pinnedB = tab({ id: 3, pinned: true });
    expect(copiesToClose([plain, pinnedA, pinnedB])).toEqual([plain]);
  });

  test("does not mutate the group", () => {
    const group = [tab({ id: 1 }), tab({ id: 2 })];
    const snapshot = [...group];
    copiesToClose(group);
    expect(group).toEqual(snapshot);
  });
});

describe("findExistingDuplicate", () => {
  test("finds an open tab with the same key", () => {
    const open = tab({ id: 1, url: "https://example.com/a" });
    const fresh = tab({ id: 2, url: "https://example.com/a" });
    expect(findExistingDuplicate(fresh, [open, fresh], KEEP_FRAGMENT)).toBe(open);
  });

  test("does not return the new tab itself", () => {
    const fresh = tab({ id: 2 });
    expect(findExistingDuplicate(fresh, [fresh], KEEP_FRAGMENT)).toBeUndefined();
  });

  test("ignores a fragment when configured", () => {
    const open = tab({ id: 1, url: "https://example.com/a" });
    const fresh = tab({ id: 2, url: "https://example.com/a#new" });
    expect(findExistingDuplicate(fresh, [open], IGNORE_FRAGMENT)).toBe(open);
    expect(findExistingDuplicate(fresh, [open], KEEP_FRAGMENT)).toBeUndefined();
  });

  test("does not match a tab in another container or private state", () => {
    const open = tab({ id: 1, cookieStoreId: "firefox-container-1" });
    const fresh = tab({ id: 2, cookieStoreId: "firefox-container-2" });
    expect(findExistingDuplicate(fresh, [open], KEEP_FRAGMENT)).toBeUndefined();
    const privateOpen = tab({ id: 3, incognito: true });
    expect(findExistingDuplicate(tab({ id: 4 }), [privateOpen], KEEP_FRAGMENT)).toBeUndefined();
  });

  test("returns undefined for a blank new tab", () => {
    const open = tab({ id: 1, url: "about:blank" });
    const fresh = tab({ id: 2, url: "about:blank" });
    expect(findExistingDuplicate(fresh, [open], KEEP_FRAGMENT)).toBeUndefined();
  });

  test("returns undefined for an empty open list", () => {
    expect(findExistingDuplicate(tab({ id: 1 }), [], KEEP_FRAGMENT)).toBeUndefined();
  });
});
