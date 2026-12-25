import { expect, test, vi } from "vitest";
import { tabGroupsTemplates, templatesSetting } from "../src/features/tab-groups-templates";
import { fakeBrowser } from "./fake-browser";

const line = "Work | https://a.test/ https://b.test/x";

test("only names with web addresses are valid", () => {
  expect(templatesSetting.isValid([line])).toBe(true);
  for (const bad of ["Work", "| https://a.test", "Work | about:config", "Work |"]) {
    expect(templatesSetting.isValid([bad])).toBe(false);
  }
});

test("a template opens its addresses as a named group", async () => {
  const fake = fakeBrowser();
  const create = vi.fn(async (_options: { url: string }) => ({ id: create.mock.calls.length }));
  const update = vi.fn(async (_id: number, _info: object) => {});
  Object.assign(fake.browser, { tabGroups: { update } });
  Object.assign(fake.browser.tabs, { create, group: async () => 9 });
  await browser.storage.local.set({ [templatesSetting.key]: [line] });
  await tabGroupsTemplates.messages?.["tab-groups-templates/open"]?.({ line, windowId: 1 }, {});
  expect(create.mock.calls.map(([o]) => o.url)).toEqual(["https://a.test/", "https://b.test/x"]);
  expect(update).toHaveBeenCalledWith(9, expect.objectContaining({ title: "Work" }));
});
