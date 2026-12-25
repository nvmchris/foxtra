import { describe, expect, test } from "vitest";
import {
  buildSession,
  parseSession,
  planRestore,
  type TabInput,
} from "../src/shared/session-snapshot";

const tab = (over: Partial<TabInput> = {}): TabInput => ({
  index: 0,
  url: "https://a.test/",
  title: "A",
  pinned: false,
  active: false,
  groupId: -1,
  cookieStoreId: "firefox-default",
  ...over,
});

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

describe("buildSession", () => {
  test("keeps tab order, pinned, active and containers", () => {
    const session = buildSession(
      [
        {
          incognito: false,
          groups: [],
          tabs: [
            tab({ index: 1, url: "https://b.test/", title: "B" }),
            tab({ index: 0, pinned: true, active: true, cookieStoreId: "firefox-container-1" }),
          ],
        },
      ],
      123,
    );
    expect(session).toEqual({
      version: 1,
      savedAt: 123,
      windows: [
        {
          groups: [],
          tabs: [
            {
              url: "https://a.test/",
              title: "A",
              pinned: true,
              active: true,
              cookieStoreId: "firefox-container-1",
              group: null,
            },
            {
              url: "https://b.test/",
              title: "B",
              pinned: false,
              active: false,
              cookieStoreId: "firefox-default",
              group: null,
            },
          ],
        },
      ],
    });
  });

  test("maps tab groups to their index in the window and keeps group fields", () => {
    const session = buildSession(
      [
        {
          incognito: false,
          groups: [
            { id: 7, title: "Work", color: "blue", collapsed: true },
            { id: 8, color: "red", collapsed: false },
          ],
          tabs: [tab({ index: 0, groupId: 7 }), tab({ index: 1, groupId: -1 })],
        },
      ],
      0,
    );
    expect(session.windows[0].groups).toEqual([
      { title: "Work", color: "blue", collapsed: true },
      { title: "", color: "red", collapsed: false },
    ]);
    expect(session.windows[0].tabs.map((t) => t.group)).toEqual([0, null]);
  });

  test("a tab whose group is not in the window is saved ungrouped", () => {
    const session = buildSession(
      [{ incognito: false, groups: [], tabs: [tab({ groupId: 99 })] }],
      0,
    );
    expect(session.windows[0].tabs[0].group).toBeNull();
  });

  test("private windows are never saved", () => {
    const session = buildSession(
      [{ incognito: true, groups: [], tabs: [tab({ url: "https://secret.test/" })] }],
      0,
    );
    expect(session.windows).toEqual([]);
  });

  test("windows without tabs are left out", () => {
    const session = buildSession(
      [
        { incognito: false, groups: [], tabs: [] },
        { incognito: false, groups: [] },
      ],
      0,
    );
    expect(session.windows).toEqual([]);
  });

  test("missing url and title are saved as empty strings", () => {
    const session = buildSession(
      [{ incognito: false, groups: [], tabs: [tab({ url: undefined, title: undefined })] }],
      0,
    );
    expect(session.windows[0].tabs[0]).toMatchObject({ url: "", title: "" });
  });

  test("empty input gives an empty session", () => {
    expect(buildSession([], 5)).toEqual({ version: 1, savedAt: 5, windows: [] });
  });

  test("does not mutate its input", () => {
    const input = deepFreeze([
      {
        incognito: false,
        groups: [{ id: 1, title: "G", color: "green" as const, collapsed: false }],
        tabs: [tab({ index: 1 }), tab({ index: 0, groupId: 1 })],
      },
    ]);
    expect(() => buildSession(input, 0)).not.toThrow();
    expect(input[0].tabs?.map((t) => t.index)).toEqual([1, 0]);
  });
});

describe("parseSession", () => {
  test("a built session survives a JSON round trip", () => {
    const built = buildSession(
      [
        {
          incognito: false,
          groups: [{ id: 1, title: "G", color: "pink", collapsed: true }],
          tabs: [tab({ groupId: 1 }), tab({ index: 1, url: undefined, title: undefined })],
        },
      ],
      42,
    );
    expect(parseSession(JSON.parse(JSON.stringify(built)))).toEqual(built);
  });

  test("returns null for data that is not a session", () => {
    for (const value of [
      null,
      undefined,
      "text",
      [],
      42,
      { version: 2, savedAt: 0, windows: [] },
      { savedAt: 0, windows: [] },
      { version: 1, windows: "nope" },
    ]) {
      expect(parseSession(value)).toBeNull();
    }
  });

  test("accepts a version 1 session with no windows", () => {
    expect(parseSession({ version: 1, savedAt: 1, windows: [] })).toEqual({
      version: 1,
      savedAt: 1,
      windows: [],
    });
  });

  test("repairs bad fields and drops bad entries without losing the rest", () => {
    const parsed = parseSession({
      version: 1,
      savedAt: "yesterday",
      windows: [
        "not a window",
        {
          groups: [null, { title: 5, color: "magenta", collapsed: "yes" }],
          tabs: [
            "not a tab",
            { url: 17, title: "T", pinned: "yes", active: 1, group: 1, cookieStoreId: "" },
            { url: "https://ok.test/", group: 9 },
          ],
        },
        { groups: [], tabs: [] },
      ],
      extra: "dropped",
    });
    expect(parsed).toEqual({
      version: 1,
      savedAt: 0,
      windows: [
        {
          groups: [
            { title: "", color: "grey", collapsed: false },
            { title: "", color: "grey", collapsed: false },
          ],
          tabs: [
            {
              url: "",
              title: "T",
              pinned: false,
              active: false,
              cookieStoreId: "firefox-default",
              group: 1,
            },
            {
              url: "https://ok.test/",
              title: "",
              pinned: false,
              active: false,
              cookieStoreId: "firefox-default",
              group: null,
            },
          ],
        },
      ],
    });
  });
});

describe("planRestore", () => {
  const saved = (tabs: Array<Record<string, unknown>>, groups: unknown[] = []) =>
    parseSession({ version: 1, savedAt: 0, windows: [{ groups, tabs }] }) ?? {
      version: 1 as const,
      savedAt: 0,
      windows: [],
    };

  test("creates the active tab normally and the others discarded with titles", () => {
    const plan = planRestore(
      saved([
        { url: "https://a.test/", title: "A", active: true },
        { url: "https://b.test/", title: "B", cookieStoreId: "firefox-container-2" },
      ]),
    );
    expect(plan.skipped).toEqual([]);
    expect(plan.windows).toEqual([
      {
        sourceIndex: 0,
        groups: [],
        tabs: [
          {
            url: "https://a.test/",
            pinned: false,
            active: true,
            discarded: false,
            cookieStoreId: "firefox-default",
          },
          {
            url: "https://b.test/",
            pinned: false,
            active: false,
            discarded: true,
            cookieStoreId: "firefox-container-2",
            title: "B",
          },
        ],
      },
    ]);
  });

  test("pinned tabs are discarded, so they do not load before they are opened", () => {
    const plan = planRestore(
      saved([
        { url: "https://a.test/", pinned: true, active: true },
        { url: "https://b.test/", pinned: true },
      ]),
    );
    expect(plan.windows[0].tabs.map((t) => [t.pinned, t.active, t.discarded])).toEqual([
      [true, true, false],
      [true, false, true],
    ]);
  });

  test("about:blank is created normally because it cannot be discarded", () => {
    const plan = planRestore(
      saved([{ url: "about:blank", title: "Blank", active: true }, { url: "https://b.test/" }]),
    );
    expect(plan.skipped).toEqual([]);
    expect(plan.windows[0].tabs[0]).toMatchObject({
      url: "about:blank",
      active: true,
      discarded: false,
    });
    expect(plan.windows[0].tabs[1]).toMatchObject({ url: "https://b.test/", discarded: true });
  });

  test("privileged and unsafe URLs are skipped with a reason and never created", () => {
    const urls = [
      "javascript:alert(1)",
      "  JAVASCRIPT:alert(1)",
      "data:text/html,hi",
      "file:///etc/hosts",
      "chrome://browser/content/browser.xhtml",
      "about:config",
      "not a url",
      "https://",
      "",
    ];
    const plan = planRestore(
      saved([...urls.map((url) => ({ url, title: "X" })), { url: "  https://ok.test/" }]),
    );
    expect(plan.skipped.map((s) => s.url)).toEqual(urls);
    for (const s of plan.skipped) expect(s.reason).not.toBe("");
    expect(plan.windows[0].tabs).toEqual([
      {
        url: "https://ok.test/",
        pinned: false,
        active: true,
        discarded: false,
        cookieStoreId: "firefox-default",
      },
    ]);
  });

  test("only http, https and about:blank are created; moz-extension is skipped", () => {
    const plan = planRestore(
      saved([{ url: "moz-extension://abc/page.html" }, { url: "http://c.test/" }]),
    );
    expect(plan.skipped.map((s) => s.url)).toEqual(["moz-extension://abc/page.html"]);
    expect(plan.windows[0].tabs.map((t) => t.url)).toEqual(["http://c.test/"]);
  });

  test("a skipped active tab hands active to the first creatable tab", () => {
    const plan = planRestore(
      saved([
        { url: "javascript:void(0)", active: true },
        { url: "https://b.test/" },
        { url: "https://c.test/" },
      ]),
    );
    expect(plan.skipped.map((s) => s.reason)).toHaveLength(1);
    expect(plan.windows[0].tabs.map((t) => [t.url, t.active, t.discarded])).toEqual([
      ["https://b.test/", true, false],
      ["https://c.test/", false, true],
    ]);
  });

  test("several saved active tabs keep only the first one active", () => {
    const plan = planRestore(
      saved([
        { url: "https://a.test/", active: true },
        { url: "https://b.test/", active: true },
      ]),
    );
    expect(plan.windows[0].tabs.map((t) => [t.active, t.discarded])).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  test("a window whose tabs are all skipped is reported, not created empty", () => {
    const plan = planRestore({
      version: 1,
      savedAt: 0,
      windows: [
        {
          groups: [],
          tabs: [
            {
              url: "file:///a",
              title: "F",
              pinned: false,
              active: false,
              cookieStoreId: "firefox-default",
              group: null,
            },
          ],
        },
        {
          groups: [],
          tabs: [
            {
              url: "https://ok.test/",
              title: "",
              pinned: false,
              active: true,
              cookieStoreId: "firefox-default",
              group: null,
            },
          ],
        },
      ],
    });
    expect(plan.windows.map((w) => w.sourceIndex)).toEqual([1]);
    expect(plan.skipped).toEqual([
      { sourceIndex: 0, url: "file:///a", title: "F", reason: expect.any(String) },
    ]);
  });

  test("groups list their created tabs by planned index and drop empty groups", () => {
    const plan = planRestore(
      saved(
        [
          { url: "https://a.test/", group: 0 },
          { url: "javascript:void(0)", group: 0 },
          { url: "https://c.test/", group: 0 },
          { url: "https://d.test/", group: 1, pinned: true },
        ],
        [
          { title: "Work", color: "blue", collapsed: true },
          { title: "Pinned only", color: "red", collapsed: false },
          { title: "Empty", color: "green", collapsed: false },
        ],
      ),
    );
    expect(plan.windows[0].groups).toEqual([
      { title: "Work", color: "blue", collapsed: true, tabs: [0, 1] },
    ]);
  });

  test("the title is only passed for discarded tabs and only when not empty", () => {
    const plan = planRestore(
      saved([
        { url: "https://a.test/", title: "", active: true },
        { url: "https://b.test/", title: "" },
      ]),
    );
    for (const t of plan.windows[0].tabs) expect(t).not.toHaveProperty("title");
  });

  test("empty session gives an empty plan", () => {
    expect(planRestore({ version: 1, savedAt: 0, windows: [] })).toEqual({
      windows: [],
      skipped: [],
    });
  });

  test("does not mutate its input", () => {
    const session = deepFreeze(
      saved(
        [{ url: "https://a.test/", active: true }, { url: "javascript:x" }],
        [{ title: "G", color: "grey", collapsed: false }],
      ),
    );
    expect(() => planRestore(session)).not.toThrow();
  });
});
