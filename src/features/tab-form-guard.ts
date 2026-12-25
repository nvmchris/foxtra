import { registerScripts } from "../core/content-scripts";
import { type Feature, on } from "../core/feature";
import type { MessageHandlers } from "../core/messaging";

const ID = "tab-form-guard";
const KEY = "tab-form-guard:dirty";

declare module "../core/messaging" {
  interface Messages {
    "tab-form-guard/dirty": (data: { dirty: boolean }) => void;
  }
}

// storage.session survives suspension of the event page. Writes go one after another.
let queue: Promise<unknown> = Promise.resolve();
const serial = (task: () => Promise<void>) => {
  const result = queue.then(task);
  queue = result.catch(() => {}); // The caller gets the error; the next write still runs.
  return result;
};

/** Tabs that have unsaved form input now. Empty while the feature is off. */
export async function formDirtyTabIds(): Promise<Set<number>> {
  const stored = (await browser.storage.session.get(KEY))[KEY];
  return new Set(Array.isArray(stored) ? (stored as number[]) : []);
}

const update = (change: (ids: Set<number>) => void) =>
  serial(async () => {
    const ids = await formDirtyTabIds();
    change(ids);
    await browser.storage.session.set({ [KEY]: [...ids] });
  });

// Registered scripts only reach pages loaded later. Once per browser session: the key exists afterwards.
async function coverOpenTabs() {
  if ((await browser.storage.session.get(KEY))[KEY] !== undefined) return;
  await update(() => {});
  for (const { id } of await browser.tabs.query({ discarded: false })) {
    // Not awaited: a busy tab must not hold up the reports. Restricted pages refuse.
    browser.scripting
      .executeScript({
        target: { tabId: id as number },
        files: [`features/${ID}.content.js`],
        injectImmediately: true,
      })
      .catch(() => {});
  }
}

const messages: MessageHandlers = {
  "tab-form-guard/dirty": (data, sender) => {
    const tabId = sender.tab?.id;
    if (tabId === undefined || typeof data?.dirty !== "boolean") return;
    return update((ids) => (data.dirty ? ids.add(tabId) : ids.delete(tabId)));
  },
};

export const tabFormGuard: Feature = {
  id: ID,
  name: "Protect unsaved forms",
  description:
    "Detects unsaved form input, so that Foxtra can keep such tabs open. Some rich editors are missed.",
  category: "tabs",
  permissions: ["scripting"],
  origins: ["<all_urls>"],
  listeners: [
    // A new document has loaded, so the earlier form state is gone. "loading" without a
    // url only means a navigation started: it may be a download or get cancelled.
    on(
      () => browser.tabs.onUpdated,
      (tabId: number, changeInfo: { status?: string; url?: string }) => {
        if (changeInfo.status === "loading" && changeInfo.url)
          return update((ids) => ids.delete(tabId));
      },
    ),
    on(
      () => browser.tabs.onRemoved,
      (tabId: number) => update((ids) => ids.delete(tabId)),
    ),
  ],
  messages,
  start: async () => {
    await registerScripts(ID, [
      {
        name: "forms",
        matches: ["<all_urls>"],
        js: [`features/${ID}.content.js`],
        allFrames: false,
        runAt: "document_idle",
      },
    ]);
    await coverOpenTabs();
  },
  stop: () => serial(() => browser.storage.session.remove(KEY)),
};
