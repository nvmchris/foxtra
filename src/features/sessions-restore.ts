import type { Feature } from "../core/feature";
import { send } from "../core/messaging";
import { actionButton } from "../popup/button";
import {
  parseSession,
  planRestore,
  type RestoreWindow,
  type SkippedTab,
  type TabOptions,
} from "../shared/session-snapshot";
import { groupTabs } from "../shared/tab-groups";
import { type Entry, LIST, sessionKey } from "./sessions-save";

export interface Failure {
  url: string;
  reason: string;
}

export interface RestoreReply {
  windows: number;
  tabs: number;
  /** Saved tabs that Firefox cannot open, with the reason. */
  skipped: SkippedTab[];
  /** Tabs, pins or groups that were not restored as saved. */
  failed: Failure[];
}

declare module "../core/messaging" {
  interface Messages {
    "sessions-restore/restore": (data: { id: string }) => RestoreReply;
  }
}

// Opening a window closes the popup, so the outcome is kept for its next opening.
const REPORT = "sessions-restore.report";

// A second restore of the same session waits for nothing: it is refused while one runs.
const running = new Set<string>();

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Opens one planned tab; returns its id, or undefined when it could not be opened. */
async function openTab(
  windowId: number,
  tab: TabOptions,
  failed: Failure[],
): Promise<number | undefined> {
  // Discarded tabs cannot be pinned, so the tab is created unpinned and pinned below. It is also
  // created inactive, so that "Choose where new tabs open" does not move it.
  const { pinned, cookieStoreId, active: _active, ...props } = tab;
  // Naming a container needs the "cookies" permission, so the default one is not named.
  const open = (store: string) =>
    browser.tabs.create({
      ...props,
      windowId,
      active: false,
      pinned: false,
      ...(store !== "firefox-default" && { cookieStoreId: store }),
    });
  let created: browser.tabs.Tab;
  try {
    created = await open(cookieStoreId);
  } catch (error) {
    if (cookieStoreId === "firefox-default") {
      failed.push({ url: tab.url, reason: errorText(error) });
      return undefined;
    }
    // The container may have been deleted since the save: open the tab in the default one.
    try {
      created = await open("firefox-default");
    } catch (retryError) {
      failed.push({ url: tab.url, reason: errorText(retryError) });
      return undefined;
    }
    failed.push({
      url: tab.url,
      reason: `container ${cookieStoreId} could not be used, opened in the default container`,
    });
  }
  if (pinned && created.id !== undefined) {
    try {
      await browser.tabs.update(created.id, { pinned: true });
    } catch (error) {
      failed.push({ url: tab.url, reason: `could not be pinned: ${errorText(error)}` });
    }
  }
  return created.id;
}

/** Opens one window with its tabs and groups. Returns how many tabs were opened. */
async function restoreWindow(win: RestoreWindow, failed: Failure[]): Promise<number> {
  // No `url` list: that would load every tab at once. Tabs are added one by one below.
  const window = await browser.windows.create({});
  const windowId = window.id;
  if (windowId === undefined) throw new Error("Firefox did not return the new window");
  // The blank tab Firefox put in the new window. Only this one is ever removed again.
  const blank = window.tabs?.[0]?.id;
  const ids: (number | undefined)[] = [];
  for (const tab of win.tabs) ids.push(await openTab(windowId, tab, failed));

  const opened = ids.filter((id): id is number => id !== undefined);
  if (opened.length === 0) {
    // Close the window only if the user has put nothing into it meanwhile.
    const left = await browser.tabs.query({ windowId });
    if (left.length === 1 && left[0].id === blank) await browser.windows.remove(windowId);
    return 0;
  }
  const active = ids[win.tabs.findIndex((tab) => tab.active)] ?? opened[0];
  // The user may have closed either tab meanwhile; the rest of the window is still restored.
  await browser.tabs.update(active, { active: true }).catch(() => {});
  if (blank !== undefined) await browser.tabs.remove(blank).catch(() => {});

  for (const group of win.groups) {
    const tabIds = group.tabs.map((i) => ids[i]).filter((id): id is number => id !== undefined);
    if (tabIds.length === 0) continue;
    try {
      const groupId = await groupTabs(tabIds, { windowId });
      await browser.tabGroups.update(groupId, {
        title: group.title,
        color: group.color,
        collapsed: group.collapsed,
      });
    } catch (error) {
      failed.push({
        url: win.tabs[group.tabs[0]].url,
        reason: `group "${group.title}" could not be restored: ${errorText(error)}`,
      });
    }
  }
  return opened.length;
}

async function restore(id: string): Promise<RestoreReply> {
  if (running.has(id)) throw new Error("This session is already being restored");
  running.add(id);
  try {
    const list = (await browser.storage.local.get(LIST))[LIST];
    if (!Array.isArray(list) || !list.some((entry) => entry?.id === id)) {
      throw new Error("No saved session has this id");
    }
    const key = sessionKey(id);
    const session = parseSession((await browser.storage.local.get(key))[key]);
    if (!session) throw new Error("The saved session cannot be read");

    const plan = planRestore(session);
    const failed: Failure[] = [];
    let windows = 0;
    let tabs = 0;
    // One window that fails must not stop the others.
    for (const win of plan.windows) {
      try {
        const opened = await restoreWindow(win, failed);
        if (opened > 0) windows++;
        tabs += opened;
      } catch (error) {
        failed.push({ url: win.tabs[0].url, reason: errorText(error) });
      }
    }
    const reply = { windows, tabs, skipped: plan.skipped, failed };
    await browser.storage.session.set({ [REPORT]: report(reply) });
    return reply;
  } finally {
    running.delete(id);
  }
}

/** What the popup says after a restore. */
export function report({ windows, tabs, skipped, failed }: RestoreReply): string {
  const problems = [...skipped, ...failed].map(({ url, reason }) => `${url}: ${reason}`);
  return [`Restored. Windows: ${windows}, tabs: ${tabs}.`, ...problems].join(" ");
}

async function render(el: HTMLElement) {
  const last = (await browser.storage.session.get(REPORT))[REPORT];
  if (typeof last === "string") {
    const note = document.createElement("p");
    note.className = "status";
    note.textContent = `Last restore: ${last}`;
    el.append(note);
  }
  const list = (await browser.storage.local.get(LIST))[LIST];
  if (!Array.isArray(list) || !list.length) {
    el.append("No saved sessions.");
    return;
  }
  // Newest first.
  for (const { id, savedAt, auto } of ([...list] as Entry[]).reverse()) {
    const kind = auto ? " (automatic)" : "";
    const label = `Restore session of ${new Date(savedAt).toLocaleString()}${kind}`;
    el.append(
      actionButton(label, async () => report(await send("sessions-restore/restore", { id }))),
    );
  }
}

export const sessionsRestore: Feature = {
  id: "sessions-restore",
  name: "Restore a saved session",
  description:
    "Opens the windows and tabs of a saved session again, as new windows. Tabs load only when you open them.",
  category: "sessions",
  // "cookies" lets tabs return to their containers.
  permissions: ["cookies", "tabGroups"],
  popup: { section: { title: "Saved sessions", render } },
  messages: {
    "sessions-restore/restore": (data, sender) => {
      if (sender.tab) throw new Error("Only extension pages can restore a session");
      if (typeof data?.id !== "string") throw new Error("A session id is needed");
      return restore(data.id);
    },
  },
  start: () => {},
  stop: () => browser.storage.session.remove(REPORT),
};
