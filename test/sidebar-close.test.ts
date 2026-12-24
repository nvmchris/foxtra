import { beforeEach, expect, test, vi } from "vitest";
import { closeTabs } from "../src/sidebar/close";
import { fakeBrowser } from "./fake-browser";

const tab = (id: number, extra = {}) => ({
  id,
  url: `https://example.com/${id}`,
  active: false,
  pinned: false,
  audible: false,
  ...extra,
});
let open: ReturnType<typeof tab>[];
let locked: Set<number>;
const remove = vi.fn(async (_ids: number[]) => {});

beforeEach(async () => {
  const fake = fakeBrowser();
  remove.mockClear();
  locked = new Set([2]);
  open = [
    tab(1, { active: true }),
    tab(2),
    tab(3),
    tab(4, { pinned: true }),
    tab(5, { url: "about:newtab" }),
    tab(6),
  ];
  Object.assign(fake.browser, {
    tabs: { query: async () => open, remove },
    sessions: { getTabValue: async (id: number) => locked.has(id) || undefined },
  });
  await fake.browser.storage.local.set({ "enabled:tab-lock": true });
  await fake.browser.storage.session.set({ "tab-form-guard:dirty": [3] });
});

test("keeps locked and unsaved tabs and asks before closing a pinned one", async () => {
  const result = await closeTabs([1, 2, 3, 4, 5]);
  expect(remove.mock.calls).toEqual([[[1, 5]]]);
  expect(result.waiting).toEqual([4]);
  expect(result.message).toContain("Kept 3 tabs");
});

test("agreeing closes the pinned tab but never a locked or unsaved one", async () => {
  await closeTabs([2, 3, 4], true);
  expect(remove.mock.calls).toEqual([[[4]]]);
});

test("closes nothing when the locks cannot be read", async () => {
  Object.assign(browser, {
    sessions: {
      getTabValue: async () => {
        throw new Error("no");
      },
    },
  });
  await expect(closeTabs([6])).rejects.toThrow("no");
  expect(remove).not.toHaveBeenCalled();
});
