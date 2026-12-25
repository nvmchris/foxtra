import { beforeEach, expect, test, vi } from "vitest";
import { answerLocally, send } from "../src/core/messaging";
import { onActionMenuClick, startActionMenu, syncActionMenu } from "../src/popup/action-menu";
import { fakeBrowser, fakeFeature } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
let ran: string[];
beforeEach(() => {
  fake = fakeBrowser();
  ran = [];
});

const actionsOf = (id: string, labels: string[]) =>
  labels.map((label) => ({ id: label, label, run: () => void ran.push(`${id}/${label}`) }));

function features() {
  return [
    fakeFeature("a", { popup: { actions: actionsOf("a", ["X"]) } }),
    fakeFeature("b", { popup: { actions: actionsOf("b", ["Y"]) } }),
  ];
}

const items = () => [...fake.browser.menus.items.values()];

test("lists only the actions of the features that run", async () => {
  await fake.browser.storage.local.set({ "enabled:a": true });
  await syncActionMenu(features());
  expect(items().map((i) => i.id)).toEqual(["action:a/X", "safe-mode"]);
  expect(items().every((i) => (i.contexts as string[]).includes("action"))).toBe(true);
});

test("a feature with no popup actions adds nothing", async () => {
  await fake.browser.storage.local.set({ "enabled:c": true });
  await syncActionMenu([fakeFeature("c")]);
  expect(items().map((i) => i.id)).toEqual(["safe-mode"]);
});

test("groups the actions under one submenu when they would not fit at the top level", async () => {
  const many = fakeFeature("a", {
    popup: { actions: actionsOf("a", ["1", "2", "3", "4", "5", "6"]) },
  });
  await fake.browser.storage.local.set({ "enabled:a": true });
  await syncActionMenu([many]);
  const top = items().filter((i) => !i.parentId);
  expect(top.map((i) => i.id)).toEqual(["actions", "safe-mode"]);
  expect(items().filter((i) => i.parentId === "actions")).toHaveLength(6);
  expect(top.length).toBeLessThanOrEqual(fake.browser.menus.ACTION_MENU_TOP_LEVEL_LIMIT);
});

test("rebuilding keeps one entry per item, also after a restart", async () => {
  await fake.browser.storage.local.set({ "enabled:a": true });
  await syncActionMenu(features());
  fake.restart();
  await syncActionMenu(features());
  expect(items().map((i) => i.id)).toEqual(["action:a/X", "safe-mode"]);
});

test("keeps the menu items of others, and removes those of a feature switched off", async () => {
  await fake.browser.storage.local.set({ "enabled:a": true });
  fake.browser.menus.create({ id: "other" });
  await syncActionMenu(features());
  await fake.browser.storage.local.set({ "enabled:a": false });
  fake.restart();
  await syncActionMenu(features());
  expect(items().map((i) => i.id)).toEqual(["other", "safe-mode"]);
});

test("the safe mode entry shows the current state", async () => {
  await fake.browser.storage.local.set({ "enabled:a": true, "core.safeMode": true });
  await syncActionMenu(features());
  expect(fake.browser.menus.items.get("safe-mode")).toMatchObject({
    type: "checkbox",
    checked: true,
  });
  expect(items().map((i) => i.id)).toEqual(["safe-mode"]);
});

test("clicking the safe mode entry switches safe mode", async () => {
  await onActionMenuClick(features(), "safe-mode");
  expect(await fake.browser.storage.local.get("core.safeMode")).toEqual({ "core.safeMode": true });
  await onActionMenuClick(features(), "safe-mode");
  expect(await fake.browser.storage.local.get("core.safeMode")).toEqual({ "core.safeMode": false });
});

test("clicking an action runs it while its feature runs, and not after it stopped", async () => {
  await fake.browser.storage.local.set({ "enabled:a": true });
  await onActionMenuClick(features(), "action:a/X");
  await onActionMenuClick(features(), "action:b/Y");
  expect(ran).toEqual(["a/X"]);
});

test("startActionMenu registers its listeners and rebuilds when a feature is switched on", async () => {
  startActionMenu(features());
  expect(fake.browser.menus.onClicked.listeners.size).toBe(1);
  await fake.browser.storage.local.set({ "enabled:a": true });
  await vi.waitFor(() => expect(items().map((i) => i.id)).toContain("action:a/X"));
});

test("an action that sends a message works from the background", async () => {
  answerLocally(async (message) => ({ ok: true, value: (message as { type: string }).type }));
  await expect(send("x/y" as never, null as never)).resolves.toBe("x/y");
  answerLocally(undefined);
});
