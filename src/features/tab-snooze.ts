import { clearAlarm, onAlarm, scheduleAlarm } from "../core/alarms";
import { reportError } from "../core/errors";
import { type Feature, on } from "../core/feature";
import { type MessageHandlers, send } from "../core/messaging";
import { actionButton } from "../popup/button";
import { openTab, type SavedTab, savedTab } from "../shared/close-tabs";
import { protectionState } from "../shared/tab-protection";

const ID = "tab-snooze";
/** storage.local: the only copy of a snoozed tab, removed only once it is open again. */
const ITEMS = `${ID}.items`;
const RETRY_MS = 5 * 60_000;

export interface Snoozed extends SavedTab {
  id: string;
  wakeAt: number;
}

declare module "../core/messaging" {
  interface Messages {
    "tab-snooze/snooze": (data: { tabId: number; wakeAt: number }) => void;
    "tab-snooze/open": (data: { id: string }) => void;
  }
}

export const snoozed = async () =>
  ((await browser.storage.local.get(ITEMS))[ITEMS] ?? []) as Snoozed[];
const store = (items: Snoozed[]) => browser.storage.local.set({ [ITEMS]: items });

// One change at a time: the alarm and start() must not both open the same tab.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(task: () => Promise<T>): Promise<T> => {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
};

/** The one alarm: the next due time, or a retry for a tab that could not be opened. */
async function schedule() {
  const items = await snoozed();
  if (!items.length) return void (await clearAlarm(ID, "wake"));
  const now = Date.now();
  const when = Math.min(...items.map((item) => (item.wakeAt > now ? item.wakeAt : now + RETRY_MS)));
  await scheduleAlarm(ID, "wake", { when });
}

async function open(item: Snoozed) {
  await openTab(item);
  await store((await snoozed()).filter((other) => other.id !== item.id));
}

const wake = () =>
  serial(async () => {
    for (const item of await snoozed()) {
      if (item.wakeAt > Date.now()) continue;
      await open(item).catch((error) => reportError(ID, "reopen a snoozed tab", error));
    }
    await schedule();
  });

async function snooze(tabId: number, wakeAt: number) {
  const tab = (await browser.tabs.get(tabId)) as browser.tabs.Tab;
  if (tab.incognito) throw new Error("Private tabs cannot be snoozed");
  if (!/^https?:/.test(tab.url ?? "")) throw new Error("Only web pages can be snoozed");
  if (!(wakeAt > Date.now())) throw new Error("The time must be in the future");
  const state = await protectionState([tab]);
  if (state.locked.has(tabId)) throw new Error("This tab is locked");
  if (state.unsavedForms.has(tabId)) throw new Error("This tab has unsaved form input");
  const item: Snoozed = { ...savedTab(tab), id: crypto.randomUUID(), wakeAt };
  // Saved first: the tab is only closed once it cannot be lost.
  const before = await snoozed();
  await store([...before, item]);
  try {
    // Closing the only tab would close the window, maybe Firefox with it.
    const siblings = await browser.tabs.query({ windowId: tab.windowId });
    if (siblings.length === 1) await browser.tabs.create({ windowId: tab.windowId });
    await browser.tabs.remove(tabId);
  } catch (error) {
    await store(before);
    throw error;
  }
  await schedule();
}

const onlyPages = (sender: browser.runtime.MessageSender) => {
  if (sender.tab) throw new Error("Only extension pages can do this");
};

const messages: MessageHandlers = {
  "tab-snooze/snooze": ({ tabId, wakeAt }, sender) => {
    onlyPages(sender);
    return serial(() => snooze(tabId, wakeAt));
  },
  "tab-snooze/open": ({ id }, sender) => {
    onlyPages(sender);
    return serial(async () => {
      const item = (await snoozed()).find((other) => other.id === id);
      if (item) await open(item);
      await schedule();
    });
  },
};

/** The value of a `datetime-local` input: local time without a zone. */
const localInput = (time: number) =>
  new Date(time - new Date(time).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

async function render(el: HTMLElement) {
  const input = document.createElement("input");
  input.type = "datetime-local";
  input.min = localInput(Date.now());
  input.value = localInput(Date.now() + 60 * 60_000);
  const label = document.createElement("label");
  label.append("Bring back at ", input);
  el.append(
    label,
    actionButton("Snooze this tab", async () => {
      const wakeAt = new Date(input.value).getTime();
      if (!(wakeAt > Date.now())) return "Choose a time in the future.";
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      try {
        await send("tab-snooze/snooze", { tabId: tab.id as number, wakeAt });
      } catch (error) {
        // Says why, for example that the tab is locked.
        return `Not snoozed: ${(error as Error).message}.`;
      }
      return "Snoozed.";
    }),
  );
  for (const item of await snoozed()) {
    const text = document.createElement("p");
    text.textContent = `${item.title || item.url} (${item.url}), back at ${new Date(item.wakeAt).toLocaleString()}`;
    el.append(
      text,
      actionButton(`Open now: ${item.title || item.url}`, async () => {
        await send("tab-snooze/open", { id: item.id });
        return "Opened.";
      }),
    );
  }
}

export const tabSnooze: Feature = {
  id: ID,
  name: "Snooze tabs",
  description:
    "Closes a tab and opens it again at the time you choose, also after a restart. Snoozed tabs are kept while this is off and return when it is on again. Private and locked tabs cannot be snoozed, nor tabs with unsaved input while Protect unsaved forms is on.",
  category: "tabs",
  permissions: ["tabs", "cookies"],
  messages,
  popup: { section: { title: "Snooze", render } },
  listeners: [onAlarm(ID, "wake", wake), on(() => browser.runtime.onStartup, wake)],
  // Alarms do not survive a restart. Not awaited: opening many tabs may take long.
  start: () => {
    wake().catch((error) => reportError(ID, "reopen snoozed tabs", error));
  },
  stop: async () => {
    await queue;
  },
};
