import { beforeEach, expect, test } from "vitest";
import { setting } from "../src/core/settings";
import { changeSetting, undoLastChange } from "../src/options/undo";
import { fakeBrowser } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
beforeEach(() => {
  fake = fakeBrowser();
});

const delay = setting("a.delay", 5, (v) => typeof v === "number" && v > 0);

test("undo restores the value from before the last change", async () => {
  await changeSetting(delay, 7);
  await changeSetting(delay, 9);
  expect(await undoLastChange()).toBe("undone");
  expect(fake.browser.storage.local.data["a.delay"]).toBe(7);
});

test("undo is skipped when the value was changed somewhere else", async () => {
  await changeSetting(delay, 7);
  await fake.browser.storage.local.set({ "a.delay": 8 });
  expect(await undoLastChange()).toBe("changed-elsewhere");
  expect(fake.browser.storage.local.data["a.delay"]).toBe(8);
});

test("a second change replaces the record, and undo works once", async () => {
  await changeSetting(delay, 7);
  expect(await undoLastChange()).toBe("undone");
  expect(await undoLastChange()).toBe("nothing");
});

test("a rejected change is not recorded", async () => {
  await changeSetting(delay, 7);
  await expect(changeSetting(delay, -1)).rejects.toThrow("a.delay");
  expect(await undoLastChange()).toBe("undone");
  expect(fake.browser.storage.local.data["a.delay"]).toBe(5);
});

test("undo with no recorded change does nothing", async () => {
  expect(await undoLastChange()).toBe("nothing");
  expect(fake.browser.storage.local.data["a.delay"]).toBeUndefined();
});
