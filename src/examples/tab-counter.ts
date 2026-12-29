// The example of docs/development.md. It is not in src/registry.ts, so it is not shipped.
import { claimBadge, releaseBadge } from "../badge";
import { type Feature, on } from "../core/feature";
import { send } from "../core/messaging";
import { getSetting, onSetting, setting } from "../core/settings";

const ID = "tab-counter";

export const webOnly = setting(`${ID}.webOnly`, false, (value) => typeof value === "boolean");

declare module "../core/messaging" {
  interface Messages {
    "tab-counter/count": (data: null) => number;
  }
}

/** `closed`: Firefox can still list a tab while it tells us that the tab is gone. */
async function countTabs(closed?: number) {
  const onlyWeb = await getSetting(webOnly);
  const tabs = await browser.tabs.query({});
  return tabs.filter(
    (tab) => !tab.incognito && tab.id !== closed && (!onlyWeb || /^https?:/.test(tab.url ?? "")),
  ).length;
}

const show = async (closed?: number) =>
  claimBadge(ID, { text: String(await countTabs(closed)), color: "#5b5bd6" });

export const tabCounter: Feature = {
  id: ID,
  name: "Tab counter",
  description: "Shows the number of open tabs on the toolbar button.",
  category: "tabs",
  // Needed to read the address of a tab.
  permissions: ["tabs"],
  settings: [{ setting: webOnly, control: { type: "switch", label: "Count only web pages" } }],
  listeners: [
    on(
      () => browser.tabs.onCreated,
      () => show(),
    ),
    on(
      () => browser.tabs.onUpdated,
      (_tabId: number, change: { url?: string }) => (change.url ? show() : undefined),
    ),
    on(
      () => browser.tabs.onRemoved,
      (tabId: number) => show(tabId),
    ),
    onSetting(webOnly, () => show()),
  ],
  messages: {
    "tab-counter/count": () => countTabs(),
  },
  popup: {
    actions: [
      {
        id: `${ID}-count`,
        label: "Count tabs",
        run: async () => `Open tabs: ${await send("tab-counter/count", null)}`,
      },
    ],
  },
  start: () => show(),
  stop: () => releaseBadge(ID),
};
