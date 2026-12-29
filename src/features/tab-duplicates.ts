import type { Feature } from "../core/feature";
import { type MessageHandlers, send } from "../core/messaging";
import { getSetting, setting } from "../core/settings";
import { actionButton } from "../popup/button";
import { closableTabs, closedTabs, closeTabs, reopenTabs } from "../shared/close-tabs";
import { copiesToClose, findDuplicateGroups } from "../shared/duplicate-tabs";
import { t } from "../shared/i18n";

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
  if (!groups.length) el.append(t("noDuplicates"));
  for (const group of groups) {
    const url = document.createElement("p");
    url.textContent = group[0].url ?? "";
    url.dir = "ltr";
    el.append(url);
    for (const [i, tab] of group.entries()) {
      el.append(
        actionButton(t("switchToCopy", i + 1, tab.title || tab.url || ""), async () => {
          await browser.tabs.update(tab.id as number, { active: true });
          await browser.windows.update(tab.windowId as number, { focused: true });
          return "";
        }),
      );
    }
  }
  const reopen = () =>
    actionButton(t("reopenDuplicates"), async () => {
      return t("reopenedTabs", await send("tab-duplicates/reopen", null));
    });
  const ids = (await extras()).map((tab) => tab.id as number);
  const hadClosed = (await closedTabs(CLOSED)).length > 0;
  if (ids.length) {
    el.append(
      actionButton(t("closeExtraCopies", ids.length), async () => {
        const closed = await send("tab-duplicates/close", { ids });
        if (closed && !hadClosed) el.append(reopen());
        return t("closedTabs", closed);
      }),
    );
  }
  if (hadClosed) el.append(reopen());
}

export const tabDuplicates: Feature = {
  id: ID,
  get name() {
    return t("tabDuplicatesName");
  },
  get description() {
    return t("tabDuplicatesDescription");
  },
  category: "tabs",
  permissions: ["tabs", "cookies"],
  settings: [
    {
      setting: ignoreFragment,
      control: {
        type: "switch",
        get label() {
          return t("tabDuplicatesIgnoreFragment");
        },
      },
    },
  ],
  messages,
  popup: {
    section: {
      get title() {
        return t("tabDuplicatesTitle");
      },
      render,
    },
  },
  start: () => {},
  stop: () => {},
};
