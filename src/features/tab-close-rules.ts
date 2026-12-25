import type { Feature } from "../core/feature";
import { type MessageHandlers, send } from "../core/messaging";
import { getSetting, setting } from "../core/settings";
import { actionButton } from "../popup/button";
import { closableTabs, closedTabs, closeTabs, reopenTabs } from "../shared/close-tabs";
import { domainOf } from "../shared/group-plan";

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
  const rules: [string, (tab: browser.tabs.Tab) => boolean][] = [
    ["to the left", (tab) => !!active && tab.index < active.index],
    ["to the right", (tab) => !!active && tab.index > active.index],
    ["of the same domain", (tab) => !!domain && domainOf(tab.url) === domain],
    [
      `not used for ${maxAgeDays} days`,
      (tab) => tab.lastAccessed !== undefined && tab.lastAccessed < before,
    ],
  ];
  return rules.map(([name, matches]) => ({ name, tabs: tabs.filter(matches) }));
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
    actionButton("Reopen tabs closed by rule", async () => {
      return `Reopened tabs: ${await send("tab-close-rules/reopen", null)}.`;
    });
  const hadClosed = (await closedTabs(CLOSED)).length > 0;
  let offered = hadClosed;
  for (const rule of matchRules(tabs, await getSetting(days), Date.now())) {
    const ids = (await closableTabs(rule.tabs)).map((tab) => tab.id as number);
    const row = actionButton(`Close ${ids.length} tabs ${rule.name}`, async () => {
      const closed = await send("tab-close-rules/close", { ids });
      if (closed && !offered) {
        offered = true;
        el.append(reopen());
      }
      return `Closed tabs: ${closed}.`;
    });
    const button = row.querySelector("button");
    if (button) button.disabled = !ids.length;
    el.append(row);
  }
  if (hadClosed) el.append(reopen());
}

export const tabCloseRules: Feature = {
  id: ID,
  name: "Close tabs by rule",
  description:
    "Buttons in the toolbar popup close the tabs left or right of the current one, of its domain, or not used for a while. Pinned, active, playing and locked tabs stay, and unsaved-form tabs while Protect unsaved forms is on. Closed tabs can be reopened.",
  category: "tabs",
  permissions: ["tabs", "cookies"],
  settings: [{ setting: days, control: { type: "number", label: "Days without use", min: 1 } }],
  messages,
  popup: { section: { title: "Close tabs", render } },
  start: () => {},
  stop: () => {},
};
