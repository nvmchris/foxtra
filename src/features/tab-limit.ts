import { type Feature, on } from "../core/feature";
import { type MessageHandlers, send } from "../core/messaging";
import { getSetting, setting } from "../core/settings";
import { actionButton } from "../popup/button";
import { closableTabs, closedTabs, closeTabs, reopenTabs } from "../shared/close-tabs";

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
      title: `${count} tabs open, your limit is ${limit}`,
      message: "Nothing was closed. The Foxtra toolbar button lists tabs you could close.",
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
  text.textContent = `Open: ${tabs.length}. Limit: ${await getSetting(max)}.`;
  el.append(text);
  const reopen = () =>
    actionButton("Reopen tabs closed for the limit", async () => {
      return `Reopened tabs: ${await send("tab-limit/reopen", null)}.`;
    });
  const hadClosed = (await closedTabs(CLOSED)).length > 0;
  let offered = hadClosed;
  if (tabs.length > (await getSetting(max))) {
    const oldest = (await closableTabs(tabs))
      .sort((a, b) => (a.lastAccessed ?? 0) - (b.lastAccessed ?? 0))
      .slice(0, OFFERED);
    for (const tab of oldest) {
      el.append(
        actionButton(`Close: ${tab.title || tab.url}`, async () => {
          const closed = await send("tab-limit/close", { ids: [tab.id as number] });
          if (closed && !offered) {
            offered = true;
            el.append(reopen());
          }
          return closed ? "Closed." : "Not closed.";
        }),
      );
    }
  }
  if (hadClosed) el.append(reopen());
}

export const tabLimit: Feature = {
  id: ID,
  name: "Limit open tabs",
  description:
    "Tells you when more tabs are open than your limit, and lists the least recently used ones in the toolbar popup. Nothing is closed unless you choose it. Private windows do not count.",
  category: "tabs",
  permissions: ["tabs", "cookies", "notifications"],
  settings: [
    { setting: max, control: { type: "number", label: "Most tabs", min: 1 } },
    {
      setting: scope,
      control: { type: "select", label: "Counted per", options: ["window", "total"] },
    },
  ],
  messages,
  popup: { section: { title: "Tab limit", render } },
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
