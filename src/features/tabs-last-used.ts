import { type Feature, on } from "../core/feature";
import { getSetting, setting } from "../core/settings";
import { t } from "../shared/i18n";

const COMMAND = "last-used-tab";

export const crossWindow = setting(
  "tabs-last-used.crossWindow",
  false,
  (value) => typeof value === "boolean",
);

/** The tab used before `current`. Reads `lastAccessed` each time, so nothing is lost when the page sleeps. */
export function previousTab(
  tabs: browser.tabs.Tab[],
  current: browser.tabs.Tab,
  inOtherWindows: boolean,
) {
  const others = tabs.filter(
    (tab) =>
      tab.id !== current.id &&
      tab.incognito === current.incognito &&
      (inOtherWindows || tab.windowId === current.windowId),
  );
  // Sort is stable: on a tie, the tab the browser lists first wins.
  return others.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
}

export async function switchToLastUsed() {
  const [current] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  if (current?.id === undefined) return;
  const target = previousTab(await browser.tabs.query({}), current, await getSetting(crossWindow));
  if (target?.id === undefined) return;
  try {
    await browser.tabs.update(target.id, { active: true });
    if (target.windowId !== undefined && target.windowId !== current.windowId) {
      await browser.windows.update(target.windowId, { focused: true });
    }
  } catch {
    // The tab was closed after the query: there is nothing to switch to.
  }
}

export const tabsLastUsed: Feature = {
  id: "tabs-last-used",
  get name() {
    return t("tabsLastUsedName");
  },
  get description() {
    return t("tabsLastUsedDescription");
  },
  category: "tabs",
  settings: [
    {
      setting: crossWindow,
      control: {
        type: "switch",
        get label() {
          return t("tabsLastUsedCrossWindow");
        },
      },
    },
  ],
  listeners: [
    on(
      () => browser.commands.onCommand,
      (command: string) => (command === COMMAND ? switchToLastUsed() : undefined),
    ),
  ],
  start() {},
  stop() {},
};
