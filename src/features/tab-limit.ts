import { type Feature, on } from "../core/feature";
import { type MessageHandlers, send } from "../core/messaging";
import { getSetting, setting } from "../core/settings";
import { actionButton } from "../popup/button";
import { closableTabs, closedTabs, closeTabs, reopenTabs } from "../shared/close-tabs";
import { t } from "../shared/i18n";

const ID = "tab-limit";
const CLOSED = `${ID}.closed`;
/** storage.session: windows (or "total") the user was already told about. */
const TOLD = `${ID}.told`;
const OFFERED = 10;

const max = setting(`${ID}.max`, 20, (v) => Number.isInteger(v) && (v as number) >= 1);
const scope = setting<"window" | "total">(
  `${ID}.scope`,
  "window",
  (v) => v === "window" || v === "total",
);

declare module "../core/messaging" {
  interface Messages {
    "tab-limit/close": (data: { ids: number[] }) => number;
    "tab-limit/reopen": (data: null) => number;
  }
}

/** The open tabs that count: normal, non-private windows. */
async function counted(windowId: number) {
  const tabs = await browser.tabs.query({ windowType: "normal" });
  const perWindow = (await getSetting(scope)) === "window";
  return (tabs as browser.tabs.Tab[]).filter(
    (tab) => !tab.incognito && (!perWindow || tab.windowId === windowId),
  );
}

let queue: Promise<unknown> = Promise.resolve();

/** Notifies once when the limit is crossed, and again only after the count was back under it. */
function check(windowId: number, closing?: number) {
  const run = queue.then(async () => {
    const key = (await getSetting(scope)) === "window" ? windowId : "total";
    const stored = (await browser.storage.session.get(TOLD))[TOLD];
    const told = (stored ?? []) as (number | string)[];
    // Firefox may still list a tab while it is being removed.
    const count = (await counted(windowId)).filter((tab) => tab.id !== closing).length;
    const limit = await getSetting(max);
    if (count > limit === told.includes(key)) return;
    const next = count > limit ? [...told, key] : told.filter((other) => other !== key);
    await browser.storage.session.set({ [TOLD]: next });
    if (count <= limit) return;
    await browser.notifications.create(ID, {
      type: "basic",
      title: t("tabLimitNoticeTitle", count, limit),
      message: t("tabLimitNoticeMessage"),
    });
  });
  queue = run.catch(() => {});
  return run;
}

const onlyPages = (sender: browser.runtime.MessageSender) => {
  if (sender.tab) throw new Error("Only extension pages can do this");
};

const messages: MessageHandlers = {
  "tab-limit/close": ({ ids }, sender) => {
    onlyPages(sender);
    return closeTabs(CLOSED, ids);
  },
  "tab-limit/reopen": (_data, sender) => {
    onlyPages(sender);
    return reopenTabs(CLOSED);
  },
};

async function render(el: HTMLElement) {
  const window = await browser.windows.getCurrent();
  const tabs = await counted(window.id as number);
  const text = document.createElement("p");
  text.textContent = t("tabLimitStatus", tabs.length, await getSetting(max));
  el.append(text);
  const reopen = () =>
    actionButton(t("tabLimitReopen"), async () => {
      return t("reopenedTabs", await send("tab-limit/reopen", null));
    });
  const hadClosed = (await closedTabs(CLOSED)).length > 0;
  let offered = hadClosed;
  if (tabs.length > (await getSetting(max))) {
    const oldest = (await closableTabs(tabs))
      .sort((a, b) => (a.lastAccessed ?? 0) - (b.lastAccessed ?? 0))
      .slice(0, OFFERED);
    for (const tab of oldest) {
      el.append(
        actionButton(t("labelledAction", t("close"), tab.title || tab.url || ""), async () => {
          const closed = await send("tab-limit/close", { ids: [tab.id as number] });
          if (closed && !offered) {
            offered = true;
            el.append(reopen());
          }
          return t(closed ? "closed" : "notClosed");
        }),
      );
    }
  }
  if (hadClosed) el.append(reopen());
}

export const tabLimit: Feature = {
  id: ID,
  get name() {
    return t("tabLimitName");
  },
  get description() {
    return t("tabLimitDescription");
  },
  category: "tabs",
  permissions: ["tabs", "cookies", "notifications"],
  settings: [
    {
      setting: max,
      control: {
        type: "number",
        get label() {
          return t("tabLimitMax");
        },
        min: 1,
      },
    },
    {
      setting: scope,
      control: {
        type: "select",
        get label() {
          return t("tabLimitScope");
        },
        options: ["window", "total"],
      },
    },
  ],
  messages,
  popup: {
    section: {
      get title() {
        return t("tabLimitTitle");
      },
      render,
    },
  },
  listeners: [
    on(
      () => browser.tabs.onCreated,
      (tab: browser.tabs.Tab) => {
        if (!tab.incognito) return check(tab.windowId as number);
      },
    ),
    on(
      () => browser.tabs.onRemoved,
      (id: number, info: { windowId: number; isWindowClosing: boolean }) => {
        if (!info.isWindowClosing) return check(info.windowId, id);
      },
    ),
  ],
  start: () => {},
  stop: async () => {
    await queue;
    await browser.storage.session.remove(TOLD);
  },
};
