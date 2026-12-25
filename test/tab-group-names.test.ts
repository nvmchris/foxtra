import { beforeEach, expect, test, vi } from "vitest";
import { tabGroupNames } from "../src/features/tab-group-names";
import { groupColor } from "../src/shared/group-plan";
import { fakeBrowser } from "./fake-browser";

let titles: Record<number, string>;
const update = vi.fn(async (id: number, info: { title: string }) => {
  titles[id] = info.title;
});

beforeEach(() => {
  const fake = fakeBrowser();
  titles = { 1: "", 2: "Mine" };
  update.mockClear();
  Object.assign(fake.browser, {
    tabGroups: { get: async (id: number) => ({ id, title: titles[id] }), update },
  });
});

const made = () =>
  browser.storage.session.set({ "tab-groups-by-domain.groups": { 1: "a.test", 2: "b.test" } });

test("names a new group from its domain and keeps a name set by the user", async () => {
  await made();
  await tabGroupNames.start();
  expect(update).toHaveBeenCalledOnce();
  expect(update).toHaveBeenCalledWith(1, { title: "a.test", color: groupColor("a.test") });
});

test("a name the user changes or clears later is not overwritten", async () => {
  await made();
  await tabGroupNames.start();
  titles[1] = "";
  update.mockClear();
  await tabGroupNames.start();
  expect(update).not.toHaveBeenCalled();
});
