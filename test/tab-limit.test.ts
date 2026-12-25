import { expect, test, vi } from "vitest";
import { tabLimit } from "../src/features/tab-limit";
import { fakeWindows } from "./fake-windows";

async function open(scope: "window" | "total") {
  const fake = fakeWindows([{ id: 1 }, { id: 2 }, { id: 3, windowId: 2 }]);
  const create = vi.fn();
  Object.assign(fake.browser, { notifications: { create } });
  await fake.browser.storage.local.set({ "tab-limit.max": 2, "tab-limit.scope": scope });
  const [created] = tabLimit.listeners ?? [];
  await created.handler(fake.state.rows[0]);
  await created.handler(fake.state.rows[0]);
  expect(fake.state.rows).toHaveLength(3);
  return create;
}

test("per window, two tabs are within a limit of two", async () => {
  expect(await open("window")).not.toHaveBeenCalled();
});

test("in total, the user is told once and nothing is closed", async () => {
  expect(await open("total")).toHaveBeenCalledTimes(1);
});
