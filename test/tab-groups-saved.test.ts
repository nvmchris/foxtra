import { beforeEach, expect, test, vi } from "vitest";
import { tabGroupsSaved } from "../src/features/tab-groups-saved";
import { fakeBrowser } from "./fake-browser";

const create = vi.fn(async ({ url }: { url: string }) => {
  if (url.startsWith("about:")) throw new Error("Illegal URL");
  return { id: create.mock.calls.length };
});
const update = vi.fn(async (_id: number, _info: object) => {});
let incognito: boolean;

beforeEach(() => {
  const fake = fakeBrowser();
  incognito = false;
  create.mockClear();
  update.mockClear();
  const tab = (id: number, url: string) => ({ id, index: id, groupId: 5, url, title: `T${id}` });
  Object.assign(fake.browser, {
    tabGroups: { query: async () => [{ id: 5, title: "Work", color: "red" }], update },
    tabs: {
      create,
      group: async () => 9,
      query: async () =>
        [tab(2, "about:config"), tab(1, "https://a.test/"), tab(3, "https://b.test/")].map((t) => ({
          ...t,
          incognito,
        })),
    },
  });
});

const call = (name: "save" | "open" | "delete", data: object) =>
  // biome-ignore lint/suspicious/noExplicitAny: each message has its own data.
  (tabGroupsSaved.messages as any)[`tab-groups-saved/${name}`](data, {});
const list = async () =>
  (await browser.storage.local.get("tab-groups-saved.list"))["tab-groups-saved.list"] as {
    id: string;
  }[];

test("keeps name, color, order and URLs, opens them again and deletes", async () => {
  await call("save", { groupId: 5 });
  const [{ id }] = await list();
  await expect(call("open", { id, windowId: 1 })).resolves.toBe("Opened. Tabs: 2, skipped: 1.");
  expect(create.mock.calls.map(([o]) => o.url)).toEqual([
    "https://a.test/",
    "about:config",
    "https://b.test/",
  ]);
  expect(update).toHaveBeenCalledWith(9, { title: "Work", color: "red" });
  await call("delete", { id });
  expect(await list()).toEqual([]);
});

test("a private group is never saved", async () => {
  incognito = true;
  await expect(call("save", { groupId: 5 })).rejects.toThrow("Private");
  expect(await list()).toBeUndefined();
});
