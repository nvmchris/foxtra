import { beforeEach, describe, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { setSetting } from "../src/core/settings";
import { setEnabled } from "../src/core/state";
import {
  crossWindow,
  previousTab,
  switchToLastUsed,
  tabsLastUsed,
} from "../src/features/tabs-last-used";
import { FakeEvent, fakeBrowser } from "./fake-browser";

type Tab = browser.tabs.Tab;
const tab = (id: number, extra: Partial<Tab> = {}) =>
  ({ id, windowId: 1, incognito: false, lastAccessed: id * 10, ...extra }) as Tab;

let fake: ReturnType<typeof fakeBrowser>;
let tabs: Tab[];
let update: ReturnType<typeof vi.fn>;
let windowsUpdate: ReturnType<typeof vi.fn>;
let onCommand: FakeEvent<[string, Tab]>;

/** Sets up the fake tabs API: `current` is the active tab of the focused window. */
function useTabs(list: Tab[]) {
  tabs = list;
  const current = list.find((t) => t.active) ?? list[0];
  Object.assign(fake.browser.tabs, {
    query: vi.fn(async (info: { active?: boolean } = {}) => (info.active ? [current] : tabs)),
    update,
  });
  Object.assign(fake.browser, { windows: { update: windowsUpdate } });
}

beforeEach(() => {
  fake = fakeBrowser();
  update = vi.fn(async () => {});
  windowsUpdate = vi.fn(async () => {});
  onCommand = new FakeEvent<[string, Tab]>();
  Object.assign(fake.browser, { commands: { onCommand } });
});

describe("previousTab", () => {
  test("picks the most recently used tab other than the current one", () => {
    const list = [
      tab(1, { lastAccessed: 100 }),
      tab(2, { lastAccessed: 300, active: true }),
      tab(3, { lastAccessed: 200 }),
    ];
    expect(previousTab(list, list[1], false)?.id).toBe(3);
  });

  test("a single tab has no previous tab", () => {
    expect(previousTab([tab(1)], tab(1), false)).toBeUndefined();
  });

  test("on a tie, the tab listed first wins", () => {
    const list = [
      tab(1, { lastAccessed: 5 }),
      tab(2, { lastAccessed: 5 }),
      tab(3, { lastAccessed: 9 }),
    ];
    expect(previousTab(list, list[2], false)?.id).toBe(1);
  });

  test("ignores other windows unless cross-window is on", () => {
    const list = [
      tab(1, { windowId: 1, lastAccessed: 50 }),
      tab(2, { windowId: 2, lastAccessed: 90 }),
      tab(3, { windowId: 1, lastAccessed: 200 }),
    ];
    expect(previousTab(list, list[2], false)?.id).toBe(1);
    expect(previousTab(list, list[2], true)?.id).toBe(2);
  });

  test("never switches between private and normal windows", () => {
    const list = [
      tab(1, { incognito: true, lastAccessed: 90 }),
      tab(2, { lastAccessed: 10 }),
      tab(3, { lastAccessed: 100 }),
    ];
    expect(previousTab(list, list[2], true)?.id).toBe(2);
  });
});

describe("switchToLastUsed", () => {
  test("with one tab, does nothing", async () => {
    useTabs([tab(1, { active: true })]);
    await switchToLastUsed();
    expect(update).not.toHaveBeenCalled();
  });

  test("activates the previous tab in the same window", async () => {
    useTabs([tab(1, { lastAccessed: 10 }), tab(2, { lastAccessed: 20, active: true })]);
    await switchToLastUsed();
    expect(update).toHaveBeenCalledWith(1, { active: true });
    expect(windowsUpdate).not.toHaveBeenCalled();
  });

  test("with cross-window off, ignores a more recent tab in another window", async () => {
    useTabs([
      tab(1, { lastAccessed: 10 }),
      tab(2, { windowId: 2, lastAccessed: 15 }),
      tab(3, { lastAccessed: 20, active: true }),
    ]);
    await switchToLastUsed();
    expect(update).toHaveBeenCalledWith(1, { active: true });
  });

  test("with cross-window on, switches to a tab in another window and focuses it", async () => {
    await setSetting(crossWindow, true);
    useTabs([
      tab(1, { lastAccessed: 10 }),
      tab(2, { windowId: 2, lastAccessed: 15 }),
      tab(3, { lastAccessed: 20, active: true }),
    ]);
    await switchToLastUsed();
    expect(update).toHaveBeenCalledWith(2, { active: true });
    expect(windowsUpdate).toHaveBeenCalledWith(2, { focused: true });
  });

  test("a tab closed before the switch is ignored", async () => {
    update.mockRejectedValueOnce(new Error("No tab with id: 1"));
    useTabs([tab(1, { lastAccessed: 10 }), tab(2, { lastAccessed: 20, active: true })]);
    await expect(switchToLastUsed()).resolves.toBeUndefined();
  });

  test("the shortcut runs the switch, and no other command does", async () => {
    useTabs([tab(1, { lastAccessed: 10 }), tab(2, { lastAccessed: 20, active: true })]);
    await setEnabled(tabsLastUsed.id, true);
    const runtime = boot([tabsLastUsed]);
    await runtime.settled();
    await Promise.all(onCommand.emit("other", tab(2)));
    expect(update).not.toHaveBeenCalled();
    await Promise.all(onCommand.emit("last-used-tab", tab(2)));
    expect(update).toHaveBeenCalledWith(1, { active: true });
  });
});
