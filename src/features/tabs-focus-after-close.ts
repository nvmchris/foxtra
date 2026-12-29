import { type Feature, on } from "../core/feature";
import { getSetting, onSetting, setting } from "../core/settings";
import { t } from "../shared/i18n";

type Tab = browser.tabs.Tab;

const ID = "tabs-focus-after-close";
const RULES = ["left", "right", "opener", "last-used"] as const;
type Rule = (typeof RULES)[number];

/** Which tab gets the focus when the active tab is closed. */
export const focusRule = setting<Rule>(`${ID}.rule`, "opener", (value) =>
  RULES.includes(value as Rule),
);

/** The id of the tab to focus once `active` closes, or -1 to leave it to Firefox. */
export function successorFor(rule: Rule, tabs: Tab[], active: Tab): number {
  const at = tabs.indexOf(active);
  const others = tabs.filter((tab) => tab !== active);
  const pick = {
    left: () => tabs[at - 1] ?? tabs[at + 1],
    right: () => tabs[at + 1] ?? tabs[at - 1],
    opener: () => others.find((tab) => tab.id === active.openerTabId),
    "last-used": () => others.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0],
  }[rule]();
  return pick?.id ?? -1;
}

/**
 * Tells Firefox in advance which tab follows the active one (`successorTabId`), so that the
 * focus never jumps after a close. `gone` is a closed tab that a query may still list.
 */
async function prepare(windowId?: number, gone?: number) {
  const tabs = (await browser.tabs.query(windowId === undefined ? {} : { windowId }))
    .filter((tab) => tab.id !== gone)
    .sort((a, b) => a.index - b.index);
  const rule = await getSetting(focusRule);
  for (const active of tabs.filter((tab) => tab.active)) {
    const inWindow = tabs.filter((tab) => tab.windowId === active.windowId);
    const successorTabId = successorFor(rule, inWindow, active);
    // The tab or its successor may have closed meanwhile; the next event sets it again.
    await browser.tabs.update(active.id as number, { successorTabId }).catch(() => {});
  }
}

export const tabsFocusAfterClose: Feature = {
  id: ID,
  get name() {
    return t("tabsFocusAfterCloseName");
  },
  get description() {
    return t("tabsFocusAfterCloseDescription");
  },
  category: "tabs",
  settings: [
    {
      setting: focusRule,
      control: {
        type: "select",
        get label() {
          return t("tabsFocusLabel");
        },
        options: RULES,
      },
    },
  ],
  listeners: [
    on(
      () => browser.tabs.onActivated,
      (info: { windowId: number }) => prepare(info.windowId),
    ),
    on(
      () => browser.tabs.onRemoved,
      (tabId: number, info: { windowId: number; isWindowClosing: boolean }) =>
        info.isWindowClosing ? undefined : prepare(info.windowId, tabId),
    ),
    on(
      () => browser.tabs.onCreated,
      (tab: Tab) => prepare(tab.windowId),
    ),
    on(
      () => browser.tabs.onMoved,
      (_tabId: number, info: { windowId: number }) => prepare(info.windowId),
    ),
    on(
      () => browser.tabs.onAttached,
      (_tabId: number, info: { newWindowId: number }) => prepare(info.newWindowId),
    ),
    on(
      () => browser.tabs.onDetached,
      (_tabId: number, info: { oldWindowId: number }) => prepare(info.oldWindowId),
    ),
    onSetting(focusRule, () => prepare()),
  ],
  start: () => prepare(),
  async stop() {
    for (const tab of await browser.tabs.query({})) {
      if ((tab.successorTabId ?? -1) === -1) continue;
      await browser.tabs.update(tab.id as number, { successorTabId: -1 }).catch(() => {});
    }
  },
};
