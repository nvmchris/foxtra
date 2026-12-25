import { describe, expect, test } from "vitest";
import {
  domainOf,
  findSameNameGroups,
  GROUP_COLORS,
  type GroupInfo,
  groupColor,
  mayRename,
  planDomainGroups,
  planMerge,
  planUndo,
  type TabInfo,
} from "../src/shared/group-plan";

const NONE = -1;

function tab(over: Partial<TabInfo> & { id: number }): TabInfo {
  return {
    windowId: 1,
    index: over.id,
    url: "https://example.com/",
    pinned: false,
    groupId: NONE,
    incognito: false,
    ...over,
  };
}

function group(over: Partial<GroupInfo> & { id: number }): GroupInfo {
  return { windowId: 1, title: "", color: "blue", collapsed: false, ...over };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

describe("domainOf", () => {
  test.each([
    ["https://example.com/a", "example.com"],
    ["http://www.example.com/", "example.com"],
    ["https://a.b.example.com:8443/x?q=1", "example.com"],
    ["https://www.bbc.co.uk/news", "bbc.co.uk"],
    ["https://shop.example.com.au/", "example.com.au"],
    ["https://example.com./", "example.com"],
  ])("registrable domain of %s", (url, expected) => {
    expect(domainOf(url)).toBe(expected);
  });

  test.each([
    ["https://alice.github.io/", "alice.github.io"],
    ["https://www.bob.blogspot.com/", "bob.blogspot.com"],
    ["https://app.appspot.com/", "app.appspot.com"],
    ["https://github.io/", "github.io"],
  ])("keeps sites on a shared host apart: %s", (url, expected) => {
    expect(domainOf(url)).toBe(expected);
  });

  test("keeps IP addresses and single-label hosts whole", () => {
    expect(domainOf("http://192.168.1.10/admin")).toBe("192.168.1.10");
    expect(domainOf("http://[::1]:8080/")).toBe("[::1]");
    expect(domainOf("http://localhost:3000/")).toBe("localhost");
  });

  test.each([
    ["about:addons"],
    ["moz-extension://0f8c2b1e-1111-2222-3333-444455556666/popup.html"],
    ["file:///home/user/a.html"],
    ["javascript:alert(1)"],
    ["data:text/html,hi"],
    ["not a url"],
    [""],
    [undefined],
  ])("returns undefined for %s", (url) => {
    expect(domainOf(url)).toBeUndefined();
  });
});

describe("groupColor and mayRename", () => {
  test("color is one of the Firefox tab group colors", () => {
    expect(GROUP_COLORS).toEqual([
      "blue",
      "cyan",
      "grey",
      "green",
      "orange",
      "pink",
      "purple",
      "red",
      "yellow",
    ]);
    for (const name of ["example.com", "", "__proto__", "a very long name"]) {
      expect(GROUP_COLORS).toContain(groupColor(name));
    }
  });

  test("color is stable for the same name", () => {
    expect(groupColor("example.com")).toBe(groupColor("example.com"));
  });

  test("renames an empty title or one we wrote last", () => {
    expect(mayRename(undefined, undefined)).toBe(true);
    expect(mayRename("", undefined)).toBe(true);
    expect(mayRename("example.com", "example.com")).toBe(true);
  });

  test("does not rename a title the user set", () => {
    expect(mayRename("Work", undefined)).toBe(false);
    expect(mayRename("Work", "example.com")).toBe(false);
  });
});

describe("planDomainGroups", () => {
  test("empty input gives no plan", () => {
    expect(planDomainGroups([], 1)).toEqual([]);
  });

  test("two tabs on one domain form one plan", () => {
    const plans = planDomainGroups([tab({ id: 1 }), tab({ id: 2 })], 2);
    expect(plans).toEqual([
      { windowId: 1, incognito: false, domain: "example.com", tabIds: [1, 2] },
    ]);
  });

  test("a single tab is not grouped when minTabs is 2", () => {
    expect(planDomainGroups([tab({ id: 1 })], 2)).toEqual([]);
  });

  test("a single tab is grouped when minTabs is 1", () => {
    expect(planDomainGroups([tab({ id: 1 })], 1)).toHaveLength(1);
  });

  test("invalid minTabs gives no plan", () => {
    const tabs = [tab({ id: 1 }), tab({ id: 2 })];
    for (const minTabs of [0, -1, 1.5, Number.NaN]) {
      expect(planDomainGroups(tabs, minTabs)).toEqual([]);
    }
  });

  test("pinned and already grouped tabs are left alone", () => {
    const tabs = [
      tab({ id: 1, pinned: true }),
      tab({ id: 2, pinned: true }),
      tab({ id: 3, groupId: 7 }),
      tab({ id: 4, groupId: 7 }),
    ];
    expect(planDomainGroups(tabs, 1)).toEqual([]);
  });

  test("restricted and invalid URLs are skipped", () => {
    const tabs = [
      tab({ id: 1, url: "about:blank" }),
      tab({ id: 2, url: "moz-extension://abc/x.html" }),
      tab({ id: 3, url: undefined }),
      tab({ id: 4, url: "bad url" }),
    ];
    expect(planDomainGroups(tabs, 1)).toEqual([]);
  });

  test("never mixes windows or private state", () => {
    const tabs = [
      tab({ id: 1, windowId: 1 }),
      tab({ id: 2, windowId: 2 }),
      tab({ id: 3, windowId: 3, incognito: true }),
      tab({ id: 4, windowId: 3, incognito: false }),
    ];
    expect(planDomainGroups(tabs, 2)).toEqual([]);
    const plans = planDomainGroups(
      [tab({ id: 1, windowId: 3, incognito: true }), tab({ id: 2, windowId: 3, incognito: true })],
      2,
    );
    expect(plans).toEqual([
      { windowId: 3, incognito: true, domain: "example.com", tabIds: [1, 2] },
    ]);
  });

  test("joins an existing group of the same domain without minTabs", () => {
    const tabs = [tab({ id: 1, groupId: 9 }), tab({ id: 2, groupId: 9 }), tab({ id: 3 })];
    expect(planDomainGroups(tabs, 5)).toEqual([
      { windowId: 1, incognito: false, domain: "example.com", tabIds: [3], groupId: 9 },
    ]);
  });

  test("does not join a group with mixed domains", () => {
    const tabs = [
      tab({ id: 1, groupId: 9 }),
      tab({ id: 2, groupId: 9, url: "https://other.org/" }),
      tab({ id: 3 }),
    ];
    expect(planDomainGroups(tabs, 1)).toEqual([
      { windowId: 1, incognito: false, domain: "example.com", tabIds: [3] },
    ]);
  });

  test("does not join a group in another window", () => {
    const tabs = [tab({ id: 1, windowId: 2, groupId: 9 }), tab({ id: 2, windowId: 1 })];
    expect(planDomainGroups(tabs, 2)).toEqual([]);
  });

  test("does not mutate frozen input", () => {
    const tabs = deepFreeze([tab({ id: 1 }), tab({ id: 2 })]);
    expect(planDomainGroups(tabs, 2)).toHaveLength(1);
  });
});

describe("planDomainGroups with owned groups", () => {
  test("joins only listed groups, by their recorded domain", () => {
    const tabs = [
      tab({ id: 1, groupId: 7, url: "https://other.org/" }),
      tab({ id: 2, groupId: 8 }),
      tab({ id: 3 }),
    ];
    expect(planDomainGroups(tabs, 2, new Map([[7, "example.com"]]))[0].groupId).toBe(7);
    expect(planDomainGroups(tabs, 2, new Map())).toEqual([]);
  });
});

describe("findSameNameGroups", () => {
  test("matches equal titles across windows", () => {
    const groups = [
      group({ id: 1, windowId: 1, title: "Work" }),
      group({ id: 2, windowId: 2, title: "Work" }),
    ];
    const tabs = [tab({ id: 10, groupId: 1 }), tab({ id: 11, windowId: 2, groupId: 2 })];
    expect(findSameNameGroups(groups, tabs)).toEqual([
      { title: "Work", targetId: 1, sourceIds: [2] },
    ]);
  });

  test("ignores surrounding spaces but not case", () => {
    const groups = [
      group({ id: 1, title: " Work " }),
      group({ id: 2, title: "Work" }),
      group({ id: 3, title: "work" }),
    ];
    const tabs = [
      tab({ id: 10, groupId: 1 }),
      tab({ id: 11, groupId: 2 }),
      tab({ id: 12, groupId: 3 }),
    ];
    expect(findSameNameGroups(groups, tabs)).toEqual([
      { title: "Work", targetId: 1, sourceIds: [2] },
    ]);
  });

  test("never matches untitled groups", () => {
    const groups = [group({ id: 1 }), group({ id: 2, title: "  " }), group({ id: 3, title: "" })];
    const tabs = [
      tab({ id: 10, groupId: 1 }),
      tab({ id: 11, groupId: 2 }),
      tab({ id: 12, groupId: 3 }),
    ];
    expect(findSameNameGroups(groups, tabs)).toEqual([]);
  });

  test("never merges private with normal groups", () => {
    const groups = [group({ id: 1, title: "Work" }), group({ id: 2, windowId: 2, title: "Work" })];
    const tabs = [
      tab({ id: 10, groupId: 1 }),
      tab({ id: 11, windowId: 2, groupId: 2, incognito: true }),
    ];
    expect(findSameNameGroups(groups, tabs)).toEqual([]);
  });

  test("empty and single groups give no sets", () => {
    expect(findSameNameGroups([], [])).toEqual([]);
    expect(
      findSameNameGroups([group({ id: 1, title: "A" })], [tab({ id: 1, groupId: 1 })]),
    ).toEqual([]);
  });
});

describe("planMerge and planUndo", () => {
  const groups = [
    group({ id: 1, windowId: 1, title: "Work", color: "red" }),
    group({ id: 2, windowId: 2, title: "Work", color: "green", collapsed: true }),
  ];
  const tabs = [
    tab({ id: 10, windowId: 1, index: 0, groupId: 1 }),
    tab({ id: 11, windowId: 2, index: 3, groupId: 2 }),
    tab({ id: 12, windowId: 2, index: 1, groupId: 2 }),
    tab({ id: 13, windowId: 2, index: 2, groupId: 2, pinned: true }),
  ];
  const set = { title: "Work", targetId: 1, sourceIds: [2] };

  test("moves unpinned source tabs into the target across windows", () => {
    const plan = planMerge(set, groups, tabs);
    expect(plan.targetId).toBe(1);
    expect(plan.tabIds).toEqual([12, 11]);
    expect(plan.crossWindow).toBe(true);
  });

  test("snapshot keeps title, color, collapsed state, window and tab indexes", () => {
    const plan = planMerge(set, groups, tabs);
    expect(plan.undo).toEqual([
      {
        title: "Work",
        color: "green",
        collapsed: true,
        windowId: 2,
        incognito: false,
        tabs: [
          { id: 12, index: 1 },
          { id: 11, index: 3 },
        ],
      },
    ]);
  });

  test("empty source is a no-op", () => {
    const plan = planMerge(set, groups, [tab({ id: 10, groupId: 1 })]);
    expect(plan.tabIds).toEqual([]);
    expect(plan.undo).toEqual([]);
  });

  test("does not mutate frozen input", () => {
    expect(() => planMerge(set, deepFreeze(groups), deepFreeze(tabs))).not.toThrow();
  });

  test("undo restores alive tabs in saved order into the window they are in", () => {
    const plan = planMerge(set, groups, tabs);
    const live = new Map([
      [12, 1],
      [11, 1],
    ]);
    expect(planUndo(plan.undo, live)).toEqual([
      {
        windowId: 1,
        title: "Work",
        color: "green",
        collapsed: true,
        tabs: [
          { id: 12, index: 1 },
          { id: 11, index: 3 },
        ],
      },
    ]);
  });

  test("undo skips dead tabs and drops groups with no tabs left", () => {
    const plan = planMerge(set, groups, tabs);
    expect(planUndo(plan.undo, new Map([[11, 1]]))[0].tabs).toEqual([{ id: 11, index: 3 }]);
    expect(planUndo(plan.undo, new Map())).toEqual([]);
  });

  test("undo keeps only the tabs in the window of the first alive tab", () => {
    const plan = planMerge(set, groups, tabs);
    const live = new Map([
      [12, 1],
      [11, 2],
    ]);
    const steps = planUndo(plan.undo, live);
    expect(steps).toHaveLength(1);
    expect(steps[0].windowId).toBe(1);
    expect(steps[0].tabs).toEqual([{ id: 12, index: 1 }]);
  });

  test("empty snapshot undoes nothing", () => {
    expect(planUndo([], new Map([[1, 1]]))).toEqual([]);
  });
});
