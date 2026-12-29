import { beforeEach, describe, expect, test, vi } from "vitest";
import { popupActions, tabUnloadManual, unloadTabs } from "../src/features/tab-unload-manual";
import { fakeBrowser } from "./fake-browser";

type FakeTab = {
  id: number;
  url: string;
  active?: boolean;
  pinned?: boolean;
  audible?: boolean;
  discarded?: boolean;
};

const web = (id: number, extra: Partial<FakeTab> = {}): FakeTab => ({
  id,
  url: `https://example.com/${id}`,
  ...extra,
});

let browser: ReturnType<typeof fakeBrowser>["browser"];
let tabs: FakeTab[];

beforeEach(() => {
  ({ browser } = fakeBrowser());
  tabs = [];
  Object.assign(browser.tabs, {
    query: vi.fn(async () => tabs),
    discard: vi.fn(async () => tabs),
  });
});

const discarded = () =>
  (browser.tabs as unknown as { discard: { mock: { calls: unknown[][] } } }).discard.mock.calls;

describe("unloading all other tabs", () => {
  test("unloads plain tabs in one call and keeps the rest with reasons", async () => {
    tabs = [
      web(1, { active: true }),
      web(2),
      web(3),
      web(4, { pinned: true }),
      web(5, { audible: true }),
      web(6, { discarded: true }),
      { id: 7, url: "about:addons" },
      web(8),
    ];
    await browser.storage.session.set({ "tab-form-guard:dirty": [8] });

    const status = await unloadTabs("others");

    expect(discarded()).toEqual([[[2, 3]]]);
    expect(status).toBe(
      "Unloaded 2, kept 6 (1 active, 1 pinned, 1 playing sound, 1 already unloaded, 1 not a web page, and 1 unsaved form)",
    );
  });

  test("reports an empty result without calling discard", async () => {
    expect(await unloadTabs("others")).toBe("No other tabs to unload.");
    expect(discarded()).toEqual([]);
  });
});

describe("unloading selected tabs", () => {
  test("a single selected tab is unloaded", async () => {
    tabs = [web(1, { active: true }), web(2)];
    Object.assign(browser.tabs, {
      query: vi.fn(async (query: unknown) => {
        expect(query).toEqual({ highlighted: true, currentWindow: true });
        return [tabs[1]];
      }),
    });

    expect(await unloadTabs("selected")).toBe("Unloaded 1");
    expect(discarded()).toEqual([[[2]]]);
  });

  test("pinned and playing picks are kept and reported", async () => {
    tabs = [web(2, { pinned: true }), web(3, { audible: true }), web(4)];
    expect(await unloadTabs("selected")).toBe("Unloaded 1, kept 2 (1 pinned and 1 playing sound)");
    expect(discarded()).toEqual([[[4]]]);
  });

  test("tabs with unsaved form input are never unloaded, even when picked", async () => {
    tabs = [web(2)];
    await browser.storage.session.set({ "tab-form-guard:dirty": [2] });
    expect(await unloadTabs("selected")).toBe("Unloaded 0, kept 1 (1 unsaved form)");
    expect(discarded()).toEqual([]);
  });

  test("an empty selection gives a message, not an error", async () => {
    expect(await unloadTabs("selected")).toBe("No tabs selected.");
    expect(discarded()).toEqual([]);
  });
});

describe("error handling and wiring", () => {
  test("a failing discard is reported and does not reject", async () => {
    tabs = [web(2)];
    Object.assign(browser.tabs, {
      discard: vi.fn(async () => {
        throw new Error("boom");
      }),
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await unloadTabs("others")).toBe("Unloading failed. See the error log.");
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  test("the popup entries are the two scopes", async () => {
    expect(popupActions.map((a) => a.id)).toEqual(["unload-selected", "unload-others"]);
  });

  test("the popup offers the actions and only the tabs permission is needed", () => {
    expect(tabUnloadManual.popup?.actions).toBe(popupActions);
    expect(tabUnloadManual.permissions).toEqual(["tabs"]);
  });
});

test("keeps a locked tab loaded and says so", async () => {
  await browser.storage.local.set({ "enabled:tab-lock": true });
  Object.assign(browser, { sessions: { getTabValue: async (id: number) => id === 2 } });
  tabs = [web(1), web(2)];
  expect(await unloadTabs("others")).toBe("Unloaded 1, kept 1 (1 locked)");
  expect(discarded()).toEqual([[[1]]]);
});
