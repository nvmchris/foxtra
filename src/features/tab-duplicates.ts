import type { Feature } from "../core/feature";
import { type MessageHandlers, send } from "../core/messaging";
import { getSetting, setting } from "../core/settings";
import { actionButton } from "../popup/button";
import { closableTabs, closedTabs, closeTabs, reopenTabs } from "../shared/close-tabs";
import { copiesToClose, findDuplicateGroups } from "../shared/duplicate-tabs";

const ID = "tab-duplicates";
const CLOSED = `${ID}.closed`;
const ignoreFragment = setting(`${ID}.ignoreFragment`, false, (v) => typeof v === "boolean");

declare module "../core/messaging" {
  interface Messages {
    "tab-duplicates/close": (data: { ids: number[] }) => number;
    "tab-duplicates/reopen": (data: null) => number;
  }
}

/** Groups of duplicates across all windows that are not private. */
export async function duplicates() {
  const tabs = (await browser.tabs.query({})).filter((tab) => !tab.incognito);
  return findDuplicateGroups(tabs, {
    ignoreFragment: await getSetting(ignoreFragment),
  }) as browser.tabs.Tab[][];
}

/** The extra copies that may be closed now. One tab of each group always stays. */
const extras = async () =>
  closableTabs((await duplicates()).flatMap(copiesToClose) as browser.tabs.Tab[]);

const onlyPages = (sender: browser.runtime.MessageSender) => {
  if (sender.tab) throw new Error("Only extension pages can do this");
};

const messages: MessageHandlers = {
  "tab-duplicates/close": async ({ ids }, sender) => {
    onlyPages(sender);
    // Only copies that are still extras: the tab that was to stay may be gone by now.
    const now = (await extras()).map((tab) => tab.id as number);
    return closeTabs(
      CLOSED,
      now.filter((id) => ids.includes(id)),
    );
  },
  "tab-duplicates/reopen": (_data, sender) => {
    onlyPages(sender);
    return reopenTabs(CLOSED);
  },
};

async function render(el: HTMLElement) {
  const groups = await duplicates();
  if (!groups.length) el.append("No duplicate tabs.");
  for (const group of groups) {
    const url = document.createElement("p");
    url.textContent = group[0].url ?? "";
    el.append(url);
    for (const [i, tab] of group.entries()) {
      el.append(
        actionButton(`Switch to copy ${i + 1}: ${tab.title || tab.url}`, async () => {
          await browser.tabs.update(tab.id as number, { active: true });
          await browser.windows.update(tab.windowId as number, { focused: true });
          return "";
        }),
      );
    }
  }
  const reopen = () =>
    actionButton("Reopen closed duplicates", async () => {
      return `Reopened tabs: ${await send("tab-duplicates/reopen", null)}.`;
    });
  const ids = (await extras()).map((tab) => tab.id as number);
  const hadClosed = (await closedTabs(CLOSED)).length > 0;
  if (ids.length) {
    el.append(
      actionButton(`Close extra copies (${ids.length})`, async () => {
        const closed = await send("tab-duplicates/close", { ids });
        if (closed && !hadClosed) el.append(reopen());
        return `Closed tabs: ${closed}.`;
      }),
    );
  }
  if (hadClosed) el.append(reopen());
}

export const tabDuplicates: Feature = {
  id: ID,
  name: "Find duplicate tabs",
  description:
    "Lists tabs that show the same page, in the toolbar popup. Closing extra copies keeps one of each and every pinned, active, playing or locked tab. Private windows are left out.",
  category: "tabs",
  permissions: ["tabs", "cookies"],
  settings: [
    {
      setting: ignoreFragment,
      control: { type: "switch", label: "Ignore the part of an address after #" },
    },
  ],
  messages,
  popup: { section: { title: "Duplicate tabs", render } },
  start: () => {},
  stop: () => {},
};
