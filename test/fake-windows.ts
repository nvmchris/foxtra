import { fakeBrowser } from "./fake-browser";

export type Row = Partial<browser.tabs.Tab> & { id: number };

/** `fakeBrowser` with one normal window whose tabs can be closed and opened. */
export function fakeWindows(rows: Row[]) {
  const fake = fakeBrowser();
  const state = {
    rows: rows.map((row, index) => ({
      url: `https://example.com/${row.id}`,
      windowId: 1,
      index,
      active: false,
      pinned: false,
      incognito: false,
      cookieStoreId: "firefox-default",
      ...row,
    })) as browser.tabs.Tab[],
    created: [] as browser.tabs._CreateCreateProperties[],
    failCreate: false,
  };
  Object.assign(fake.browser.tabs, {
    query: async (info: { active?: boolean; windowId?: number } = {}) =>
      structuredClone(
        state.rows.filter(
          (tab) =>
            (info.active === undefined || tab.active === info.active) &&
            (info.windowId === undefined || tab.windowId === info.windowId),
        ),
      ),
    get: async (id: number) => {
      const tab = state.rows.find((row) => row.id === id);
      if (!tab) throw new Error(`Invalid tab ID: ${id}`);
      return structuredClone(tab);
    },
    remove: async (id: number) => {
      state.rows = state.rows.filter((row) => row.id !== id);
    },
    create: async (info: browser.tabs._CreateCreateProperties) => {
      if (state.failCreate) throw new Error("cannot open");
      state.created.push(info);
    },
  });
  Object.assign(fake.browser, {
    windows: {
      getAll: async () => [{ id: 1, incognito: false, focused: true }],
      create: async () => {},
    },
  });
  return { ...fake, state };
}
