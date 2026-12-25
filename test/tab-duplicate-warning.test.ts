import { expect, test, vi } from "vitest";
import { tabDuplicateWarning } from "../src/features/tab-duplicate-warning";
import { FakeEvent } from "./fake-browser";
import { fakeWindows } from "./fake-windows";

const url = "https://example.com/a";

async function open(rules: Record<string, "block">) {
  const fake = fakeWindows([
    { id: 1, url },
    { id: 2, url: "about:blank" },
  ]);
  const create = vi.fn();
  Object.assign(fake.browser.tabs, { onRemoved: new FakeEvent() });
  Object.assign(fake.browser, { notifications: { create, onClicked: new FakeEvent() } });
  await fake.browser.storage.local.set({ "tab-duplicate-warning.siteRules": rules });
  const [created, updated] = tabDuplicateWarning.listeners ?? [];
  await created.handler(fake.state.rows[1]);
  fake.state.rows[1].url = url;
  // The second load of the same tab must not warn again.
  for (let i = 0; i < 2; i++) await updated.handler(2, { url }, fake.state.rows[1]);
  return create;
}

test("warns once when a new tab opens an open page, and names the existing tab", async () => {
  const create = await open({});
  expect(create).toHaveBeenCalledTimes(1);
  expect(create.mock.calls[0][0]).toBe("tab-duplicate-warning:1");
});

test("no warning on a site switched off", async () => {
  expect(await open({ "example.com": "block" })).not.toHaveBeenCalled();
});
