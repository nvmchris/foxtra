import type { Feature } from "../core/feature";
import { type MessageHandlers, send } from "../core/messaging";
import { getSetting, setting } from "../core/settings";
import { actionButton } from "../popup/button";
import { closableTabs, closedTabs, closeTabs, reopenTabs } from "../shared/close-tabs";
import { domainOf } from "../shared/group-plan";
import { plural, t } from "../shared/i18n";

const ID = "tab-close-rules";
const CLOSED = `${ID}.closed`;
const days = setting(
  `${ID}.days`,
  7,
  (v) => typeof v === "number" && Number.isInteger(v) && v >= 1,
);

declare module "../core/messaging" {
  interface Messages {
    "tab-close-rules/close": (data: { ids: number[] }) => number;
    "tab-close-rules/reopen": (data: null) => number;
  }
}

/** The tabs of the current window that each rule matches, before protection. */
export function matchRules(tabs: browser.tabs.Tab[], maxAgeDays: number, now: number) {
  const active = tabs.find((tab) => tab.active);
  const domain = domainOf(active?.url);
  const before = now - maxAgeDays * 86_400_000;
  const rules: [(count: number) => string, (tab: browser.tabs.Tab) => boolean][] = [
    [
      (count) => plural("closeRuleLeft", count, count),
      (tab) => !!active && tab.index < active.index,
    ],
    [
      (count) => plural("closeRuleRight", count, count),
      (tab) => !!active && tab.index > active.index,
    ],
    [
      (count) => plural("closeRuleDomain", count, count),
      (tab) => !!domain && domainOf(tab.url) === domain,
    ],
    [
      (count) =>
        plural("closeRuleUnused", count, count, plural("unusedDays", maxAgeDays, maxAgeDays)),
      (tab) => tab.lastAccessed !== undefined && tab.lastAccessed < before,
    ],
  ];
  return rules.map(([label, matches]) => ({ label, tabs: tabs.filter(matches) }));
}

const onlyPages = (sender: browser.runtime.MessageSender) => {
  if (sender.tab) throw new Error("Only extension pages can do this");
};

const messages: MessageHandlers = {
  "tab-close-rules/close": ({ ids }, sender) => {
    onlyPages(sender);
    return closeTabs(CLOSED, ids);
  },
  "tab-close-rules/reopen": (_data, sender) => {
    onlyPages(sender);
    return reopenTabs(CLOSED);
  },
};

async function render(el: HTMLElement) {
  const tabs = await browser.tabs.query({ currentWindow: true });
  const reopen = () =>
    actionButton(t("reopenClosedByRule"), async () => {
      return t("reopenedTabs", await send("tab-close-rules/reopen", null));
    });
  const hadClosed = (await closedTabs(CLOSED)).length > 0;
  let offered = hadClosed;
  for (const rule of matchRules(tabs, await getSetting(days), Date.now())) {
    const ids = (await closableTabs(rule.tabs)).map((tab) => tab.id as number);
    const row = actionButton(rule.label(ids.length), async () => {
      const closed = await send("tab-close-rules/close", { ids });
      if (closed && !offered) {
        offered = true;
        el.append(reopen());
      }
      return t("closedTabs", closed);
    });
    const button = row.querySelector("button");
    if (button) button.disabled = !ids.length;
    el.append(row);
  }
  if (hadClosed) el.append(reopen());
}

export const tabCloseRules: Feature = {
  id: ID,
  get name() {
    return t("tabCloseRulesName");
  },
  get description() {
    return t("tabCloseRulesDescription");
  },
  category: "tabs",
  permissions: ["tabs", "cookies"],
  settings: [
    {
      setting: days,
      control: {
        type: "number",
        get label() {
          return t("forgottenTabsDays");
        },
        min: 1,
      },
    },
  ],
  messages,
  popup: {
    section: {
      get title() {
        return t("tabCloseRulesTitle");
      },
      render,
    },
  },
  start: () => {},
  stop: () => {},
};
