import { beforeEach, describe, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { send } from "../src/core/messaging";
import { setEnabled } from "../src/core/state";
import { sessionsSave } from "../src/features/sessions-save";
import { parseSession } from "../src/shared/session-snapshot";
import { fakeBrowser } from "./fake-browser";

const LIST = "sessions-save.list";

type Tab = {
  id: number;
  index: number;
  url: string;
  title: string;
  pinned: boolean;
  active: boolean;
  groupId: number;
  cookieStoreId: string;
};
type Win = { id: number; incognito: boolean; tabs: Tab[]; groups: unknown[] };

let fake: ReturnType<typeof fakeBrowser>;
let wins: Win[];

const tab = (over: Partial<Tab> = {}): Tab => ({
  id: 1,
  index: 0,
  url: "https://a.test/",
  title: "A",
  pinned: false,
  active: false,
  groupId: -1,
  cookieStoreId: "firefox-default",
  ...over,
});

const sessionsSaved = async () => {
  const list = (await browser.storage.local.get(LIST))[LIST] as { id: string }[] | undefined;
  return list ?? [];
};

const save = () => send("sessions-save/save", null);

beforeEach(async () => {
  fake = fakeBrowser();
  fake.browser.permissions.granted.add("tabs");
  fake.browser.permissions.granted.add("tabGroups");
  fake.browser.permissions.granted.add("cookies");
  wins = [];
  Object.assign(fake.browser, {
    windows: {
      getAll: async () =>
        structuredClone(wins.map(({ id, incognito, tabs }) => ({ id, incognito, tabs }))),
    },
    tabGroups: {
      query: async ({ windowId }: { windowId: number }) =>
        structuredClone(wins.find((w) => w.id === windowId)?.groups ?? []),
    },
  });
  await setEnabled("sessions-save", true);
  boot([sessionsSave]);
});

describe("sessions-save", () => {
  test("saves order, pinned state, groups and containers", async () => {
    wins = [
      {
        id: 1,
        incognito: false,
        groups: [{ id: 7, title: "Work", color: "blue", collapsed: true }],
        tabs: [
          tab({ id: 2, index: 1, url: "https://b.test/", title: "B", groupId: 7 }),
          tab({
            id: 3,
            index: 0,
            url: "https://c.test/",
            title: "C",
            pinned: true,
            active: true,
            cookieStoreId: "firefox-container-1",
          }),
        ],
      },
    ];
    const reply = await save();
    expect(reply).toMatchObject({ windows: 1, tabs: 2 });

    const [entry] = await sessionsSaved();
    expect(entry.id).toBe(reply.id);
    const stored = (await browser.storage.local.get(`sessions-save.session.${reply.id}`))[
      `sessions-save.session.${reply.id}`
    ];
    expect(parseSession(stored)?.windows).toEqual([
      {
        groups: [{ title: "Work", color: "blue", collapsed: true }],
        tabs: [
          {
            url: "https://c.test/",
            title: "C",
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
            group: 0,
          },
        ],
      },
    ]);
  });

  test("private windows are never saved", async () => {
    wins = [
      { id: 1, incognito: true, groups: [], tabs: [tab({ url: "https://secret.test/" })] },
      { id: 2, incognito: false, groups: [], tabs: [tab({ url: "https://open.test/" })] },
    ];
    expect(await save()).toMatchObject({ windows: 1, tabs: 1 });
    const stored = JSON.stringify(fake.browser.storage.local.data);
    expect(stored).not.toContain("secret.test");
    expect(stored).toContain("open.test");
  });

  test("windows without tabs are skipped, and nothing is written when no window is left", async () => {
    wins = [{ id: 1, incognito: false, groups: [], tabs: [] }];
    await expect(save()).rejects.toThrow("No normal window with tabs to save");
    expect(await sessionsSaved()).toEqual([]);
  });

  test("a failed write keeps the sessions saved earlier", async () => {
    wins = [{ id: 1, incognito: false, groups: [], tabs: [tab()] }];
    const first = await save();
    vi.spyOn(fake.browser.storage.local, "set").mockRejectedValueOnce(new Error("disk full"));
    await expect(save()).rejects.toThrow("disk full");
    expect((await sessionsSaved()).map((e) => e.id)).toEqual([first.id]);
    expect(fake.browser.storage.local.data[`sessions-save.session.${first.id}`]).toBeDefined();
  });

  test("two saves at the same time both end up in the list", async () => {
    wins = [{ id: 1, incognito: false, groups: [], tabs: [tab()] }];
    const [a, b] = await Promise.all([save(), save()]);
    expect(a.id).not.toBe(b.id);
    expect((await sessionsSaved()).map((e) => e.id)).toEqual([a.id, b.id]);
  });

  test("a content script cannot save a session", async () => {
    wins = [{ id: 1, incognito: false, groups: [], tabs: [tab()] }];
    fake.browser.runtime.sender = { tab: { id: 5 } };
    await expect(save()).rejects.toThrow("Only extension pages");
    expect(await sessionsSaved()).toEqual([]);
  });
});

test("the popup action saves and says what was saved", async () => {
  wins = [{ id: 1, incognito: false, groups: [], tabs: [tab({ id: 2, url: "https://a.test/" })] }];
  await expect(sessionsSave.popup?.actions?.[0]?.run()).resolves.toBe(
    "Saved. Windows: 1, tabs: 1.",
  );
});
