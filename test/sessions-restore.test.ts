import { beforeEach, describe, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { send } from "../src/core/messaging";
import { setEnabled } from "../src/core/state";
import { sessionsRestore } from "../src/features/sessions-restore";
import { LIST, sessionKey } from "../src/features/sessions-save";
import { fakeBrowser } from "./fake-browser";

type Saved = Record<string, unknown>;

let fake: ReturnType<typeof fakeBrowser>;
let nextTabId: number;

const savedTab = (over: Saved = {}) => ({
  url: "https://a.test/",
  title: "A",
  pinned: false,
  active: false,
  cookieStoreId: "firefox-default",
  group: null,
  ...over,
});

/** Stores one saved session with the given windows, the way sessions-save writes it. */
async function storeSession(windows: Saved[]) {
  await browser.storage.local.set({
    [LIST]: [{ id: "s1", savedAt: 1 }],
    [sessionKey("s1")]: { version: 1, savedAt: 1, windows },
  });
}

const restore = (id = "s1") => send("sessions-restore/restore", { id });

type CreateProps = { url: string; discarded: boolean; pinned: boolean; cookieStoreId: string };
const created = () =>
  (browser.tabs.create as ReturnType<typeof vi.fn>).mock.calls.map(
    (call) => call[0] as CreateProps,
  );

beforeEach(async () => {
  fake = fakeBrowser();
  fake.browser.permissions.granted.add("tabGroups");
  fake.browser.permissions.granted.add("cookies");
  nextTabId = 100;
  Object.assign(fake.browser, {
    windows: {
      create: vi.fn(async () => ({ id: 9, tabs: [{ id: 50 }] })),
      remove: vi.fn(async () => {}),
    },
    tabGroups: { update: vi.fn(async () => ({})) },
  });
  Object.assign(fake.browser.tabs, {
    create: vi.fn(async () => ({ id: nextTabId++ })),
    update: vi.fn(async () => ({})),
    remove: vi.fn(async () => {}),
    group: vi.fn(async () => 5),
    query: vi.fn(async () => [{ id: 50 }]),
  });
  await setEnabled("sessions-restore", true);
  boot([sessionsRestore]);
});

describe("sessions-restore", () => {
  test("tabs load only when opened: the active tab loads, the others are discarded", async () => {
    await storeSession([
      {
        groups: [],
        tabs: [
          savedTab({ url: "https://a.test/" }),
          savedTab({ url: "https://b.test/", active: true }),
          savedTab({ url: "https://c.test/" }),
        ],
      },
    ]);
    await restore();
    expect(created().map((c) => [c.url, c.discarded])).toEqual([
      ["https://a.test/", true],
      ["https://b.test/", false],
      ["https://c.test/", true],
    ]);
  });

  test("windows are created without a url list, and the blank tab is removed", async () => {
    await storeSession([{ groups: [], tabs: [savedTab()] }]);
    await restore();
    expect(browser.windows.create).toHaveBeenCalledWith({});
    expect(browser.tabs.remove).toHaveBeenCalledWith(50);
    expect(browser.tabs.update).toHaveBeenCalledWith(100, { active: true });
  });

  test("order is kept, and a pinned tab is created unpinned and pinned afterwards", async () => {
    await storeSession([
      {
        groups: [],
        tabs: [
          savedTab({ url: "https://p.test/", pinned: true, active: true }),
          savedTab({ url: "https://q.test/" }),
        ],
      },
    ]);
    const reply = await restore();
    expect(created().map((c) => [c.url, c.pinned])).toEqual([
      ["https://p.test/", false],
      ["https://q.test/", false],
    ]);
    expect(browser.tabs.update).toHaveBeenCalledWith(100, { pinned: true });
    expect(reply).toMatchObject({ windows: 1, tabs: 2, failed: [] });
  });

  test("one failing URL does not stop the rest", async () => {
    (browser.tabs.create as ReturnType<typeof vi.fn>).mockImplementation(
      async (props: { url: string }) => {
        if (props.url === "https://bad.test/") throw new Error("refused");
        return { id: nextTabId++ };
      },
    );
    await storeSession([
      {
        groups: [],
        tabs: [
          savedTab({ url: "https://a.test/", active: true }),
          savedTab({ url: "https://bad.test/" }),
          savedTab({ url: "https://c.test/" }),
        ],
      },
    ]);
    const reply = await restore();
    // The refused call is still a call; the loop went on to the tab after it.
    expect(created().map((c) => c.url)).toEqual([
      "https://a.test/",
      "https://bad.test/",
      "https://c.test/",
    ]);
    expect(reply.failed).toEqual([{ url: "https://bad.test/", reason: "refused" }]);
    // The popup has closed by now, so the outcome has to be readable later.
    const kept = await browser.storage.session.get("sessions-restore.report");
    expect(kept["sessions-restore.report"]).toContain("https://bad.test/: refused");
    expect(reply.tabs).toBe(2);
  });

  test("unsafe URLs are never opened and are listed as skipped", async () => {
    await storeSession([
      {
        groups: [],
        tabs: [
          savedTab({ url: "javascript:alert(1)", active: true }),
          savedTab({ url: "about:config" }),
          savedTab({ url: "https://ok.test/" }),
        ],
      },
    ]);
    const reply = await restore();
    expect(created().map((c) => c.url)).toEqual(["https://ok.test/"]);
    expect(reply.skipped.map((s) => s.url)).toEqual(["javascript:alert(1)", "about:config"]);
  });

  test("a container that no longer exists opens the tab in the default one and is reported", async () => {
    (browser.tabs.create as ReturnType<typeof vi.fn>).mockImplementation(
      async (props: { cookieStoreId: string }) => {
        if (props.cookieStoreId === "firefox-container-9") throw new Error("no such store");
        return { id: nextTabId++ };
      },
    );
    await storeSession([
      {
        groups: [],
        tabs: [
          savedTab({ url: "https://a.test/", active: true }),
          savedTab({ url: "https://b.test/", cookieStoreId: "firefox-container-9" }),
        ],
      },
    ]);
    const reply = await restore();
    expect(created().map((c) => [c.url, c.cookieStoreId])).toEqual([
      ["https://a.test/", undefined],
      ["https://b.test/", "firefox-container-9"],
      ["https://b.test/", undefined],
    ]);
    expect(reply.failed).toEqual([
      {
        url: "https://b.test/",
        reason: "container firefox-container-9 could not be used, opened in the default container",
      },
    ]);
    expect(reply.tabs).toBe(2);
  });

  test("groups are recreated with their title, color and collapsed state", async () => {
    await storeSession([
      {
        groups: [{ title: "Work", color: "blue", collapsed: true }],
        tabs: [savedTab({ active: true }), savedTab({ url: "https://b.test/", group: 0 })],
      },
    ]);
    await restore();
    expect(browser.tabs.group).toHaveBeenCalledWith({
      tabIds: [101],
      createProperties: { windowId: 9 },
    });
    expect(browser.tabGroups.update).toHaveBeenCalledWith(5, {
      title: "Work",
      color: "blue",
      collapsed: true,
    });
  });

  test("a second restore of a session is refused while the first one runs", async () => {
    await storeSession([{ groups: [], tabs: [savedTab({ active: true })] }]);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    (browser.tabs.create as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => {
      await gate;
      return { id: 1 };
    });
    const first = restore();
    await expect(restore()).rejects.toThrow("already being restored");
    release();
    await expect(first).resolves.toMatchObject({ windows: 1, tabs: 1 });
  });

  test("a window where nothing opened is closed only while it holds just its blank tab", async () => {
    (browser.tabs.create as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("refused"));
    await storeSession([{ groups: [], tabs: [savedTab()] }]);
    await restore();
    expect(browser.windows.remove).toHaveBeenCalledWith(9);

    (browser.windows.remove as ReturnType<typeof vi.fn>).mockClear();
    (browser.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 50 }, { id: 51 }]);
    await restore();
    expect(browser.windows.remove).not.toHaveBeenCalled();
  });

  test("an unknown session id is refused and nothing is opened", async () => {
    await storeSession([{ groups: [], tabs: [savedTab()] }]);
    await expect(restore("nope")).rejects.toThrow("No saved session has this id");
    expect(browser.windows.create).not.toHaveBeenCalled();
  });
});
