import { expect, test } from "vitest";
import { menuItems, runAction, type TabAction, tabActions } from "../src/sidebar/tab-menu";

type Call = [string, ...unknown[]];

// Records every call; `tabs` answers get() with the given state.
const fakeApi = (state: { pinned?: boolean; muted?: boolean } = {}) => {
  const calls: Call[] = [];
  const record =
    (name: string) =>
    async (...args: unknown[]) => {
      calls.push([name, ...args]);
      return {};
    };
  const api = {
    tabs: {
      get: async (id: number) => {
        calls.push(["tabs.get", id]);
        return { id, pinned: state.pinned, mutedInfo: { muted: state.muted } };
      },
      move: record("tabs.move"),
      update: record("tabs.update"),
      duplicate: record("tabs.duplicate"),
      reload: record("tabs.reload"),
    },
    windows: { create: record("windows.create") },
  };
  return { api: api as unknown as typeof browser, calls };
};

test("each action calls the matching API with the tab id", async () => {
  const expected: [Exclude<TabAction, "close">, Call[]][] = [
    ["duplicate", [["tabs.duplicate", 7]]],
    ["new-window", [["windows.create", { tabId: 7 }]]],
    ["reload", [["tabs.reload", 7]]],
  ];
  for (const [action, calls] of expected) {
    const fake = fakeApi();
    await runAction(action, [7], 7, fake.api);
    expect(fake.calls).toEqual(calls);
  }
});

test("pin and mute flip the state the tab has when the action runs", async () => {
  const pin = fakeApi({ pinned: false });
  await runAction("pin", [7], 7, pin.api);
  expect(pin.calls).toEqual([
    ["tabs.get", 7],
    ["tabs.update", 7, { pinned: true }],
  ]);

  const mute = fakeApi({ muted: true });
  await runAction("mute", [7], 7, mute.api);
  expect(mute.calls).toEqual([
    ["tabs.get", 7],
    ["tabs.update", 7, { muted: false }],
  ]);
});

test("an action covers all the tabs, with the state of the tab the menu opened on", async () => {
  const pin = fakeApi({ pinned: true });
  await runAction("pin", [3, 7], 7, pin.api);
  expect(pin.calls).toEqual([
    ["tabs.get", 7],
    ["tabs.update", 3, { pinned: false }],
    ["tabs.update", 7, { pinned: false }],
  ]);
  expect(menuItems({ pinned: false } as browser.tabs.Tab, 2)[0][1]).toBe("Close 2 tabs");
});

test("every action has a menu item with its label", () => {
  const plain = menuItems({
    id: 1,
    pinned: false,
    mutedInfo: { muted: false },
  } as browser.tabs.Tab);
  expect(plain.map(([action]) => action)).toEqual([...tabActions]);
  expect(plain.find(([action]) => action === "pin")?.[1]).toBe("Pin tab");
  expect(plain.find(([action]) => action === "mute")?.[1]).toBe("Mute tab");

  const changed = menuItems({
    id: 1,
    pinned: true,
    mutedInfo: { muted: true },
  } as browser.tabs.Tab);
  expect(changed.find(([action]) => action === "pin")?.[1]).toBe("Unpin tab");
  expect(changed.find(([action]) => action === "mute")?.[1]).toBe("Unmute tab");
});
