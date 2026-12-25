import { expect, test } from "vitest";
import { tabMuteRules } from "../src/features/tab-mute-rules";
import { FakeEvent } from "./fake-browser";
import { fakeWindows } from "./fake-windows";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test("mutes listed sites, respects unmuting across a wake-up, unmutes after leaving", async () => {
  const fake = fakeWindows([
    { id: 1, url: "https://www.example.com/", mutedInfo: { muted: false } },
  ]);
  const tab = () => fake.state.rows[0];
  Object.assign(fake.browser.tabs, {
    onRemoved: new FakeEvent(),
    update: async (_id: number, { muted }: { muted: boolean }) => {
      tab().mutedInfo = { muted, reason: "extension" };
    },
  });
  await fake.browser.storage.local.set({ "tab-mute-rules.sites": ["example.com"] });
  await tabMuteRules.start();
  await flush();
  expect(tab().mutedInfo?.muted).toBe(true);

  tab().mutedInfo = { muted: false, reason: "user" };
  await tabMuteRules.start(); // A wake-up must not mute it again before the event is handled.
  await flush();
  expect(tab().mutedInfo?.muted).toBe(false);
  const updated = tabMuteRules.listeners?.[1];
  await updated?.handler(1, { mutedInfo: tab().mutedInfo }, tab());
  await updated?.handler(1, { url: tab().url }, tab());
  expect(tab().mutedInfo?.muted).toBe(false);

  tab().url = "https://m.example.com/";
  await updated?.handler(1, { url: tab().url }, tab());
  expect(tab().mutedInfo?.muted).toBe(false);

  tab().url = "https://other.test/";
  await updated?.handler(1, { url: tab().url }, tab());
  tab().url = "https://example.com/";
  delete (tab() as { mutedInfo?: unknown }).mutedInfo;
  await updated?.handler(1, { url: tab().url }, tab());
  expect(tab().mutedInfo).toBeUndefined(); // Still the site where the user unmuted it.
});

test("a tab muted by the rule is unmuted when it goes elsewhere", async () => {
  const fake = fakeWindows([{ id: 1, url: "https://example.com/" }]);
  Object.assign(fake.browser.tabs, {
    update: async (_id: number, { muted }: { muted: boolean }) => {
      fake.state.rows[0].mutedInfo = { muted, reason: "extension" };
    },
  });
  await fake.browser.storage.local.set({ "tab-mute-rules.sites": ["example.com"] });
  const updated = tabMuteRules.listeners?.[1];
  await updated?.handler(1, { url: "x" }, fake.state.rows[0]);
  fake.state.rows[0].url = "https://other.test/";
  await updated?.handler(1, { url: "x" }, fake.state.rows[0]);
  expect(fake.state.rows[0].mutedInfo?.muted).toBe(false);
});
