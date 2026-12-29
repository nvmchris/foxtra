import { registerScripts } from "../core/content-scripts";
import { type Feature, on } from "../core/feature";
import type { MessageHandlers } from "../core/messaging";
import { batchedStorage } from "../shared/batched-storage";
import { t } from "../shared/i18n";

const ID = "tab-form-guard";
const KEY = "tab-form-guard:dirty";

declare module "../core/messaging" {
  interface Messages {
    "tab-form-guard/dirty": (data: { dirty: boolean }) => void;
  }
}

const parse = (stored: unknown) => new Set(Array.isArray(stored) ? (stored as number[]) : []);
// storage.session survives suspension of the event page.
const store = batchedStorage("session", KEY, parse, (ids) => [...ids]);

/** Tabs that have unsaved form input now. Empty while the feature is off. */
export async function formDirtyTabIds(): Promise<Set<number>> {
  return parse((await browser.storage.session.get(KEY))[KEY]);
}

const update = (change: (ids: Set<number>) => void) => store.update(change);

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
    return update((ids) => {
      if (data.dirty) ids.add(tabId);
      else ids.delete(tabId);
    });
  },
};

export const tabFormGuard: Feature = {
  id: ID,
  get name() {
    return t("tabFormGuardName");
  },
  get description() {
    return t("tabFormGuardDescription");
  },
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
          return update((ids) => {
            ids.delete(tabId);
          });
      },
    ),
    on(
      () => browser.tabs.onRemoved,
      (tabId: number) =>
        update((ids) => {
          ids.delete(tabId);
        }),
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
  stop: () => store.remove(),
};
