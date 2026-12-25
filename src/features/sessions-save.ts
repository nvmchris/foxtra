import type { Feature } from "../core/feature";
import { send } from "../core/messaging";
import {
  buildSession,
  parseSession,
  planRestore,
  type Session,
  type WindowInput,
} from "../shared/session-snapshot";

// One key per session, plus a list of them. A save adds a key and rewrites the list in one
// set call, so a failed write leaves earlier sessions untouched.
export const LIST = "sessions-save.list";
export const sessionKey = (id: string) => `sessions-save.session.${id}`;

export interface Entry {
  id: string;
  savedAt: number;
  /** Saved automatically. Only these entries are ever replaced by newer ones. */
  auto?: true;
}

export interface SaveReply {
  id: string;
  savedAt: number;
  windows: number;
  tabs: number;
}

declare module "../core/messaging" {
  interface Messages {
    "sessions-save/save": (data: null) => SaveReply;
  }
}

// Saves run one after another, so two saves never read the same list and lose an entry.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(task: () => Promise<T>): Promise<T> => {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
};

async function readWindows(): Promise<WindowInput[]> {
  const windows = await browser.windows.getAll({ populate: true, windowTypes: ["normal"] });
  return Promise.all(
    windows
      .filter((win) => !win.incognito && win.id !== undefined)
      .map(async (win) => ({
        incognito: false,
        tabs: win.tabs,
        // Without a window id the query would return the groups of every window.
        groups: (await browser.tabGroups?.query({ windowId: win.id })) ?? [],
      })),
  );
}

async function readList(): Promise<Entry[]> {
  const stored = (await browser.storage.local.get(LIST))[LIST];
  // Existing entries are kept as they are, even ones this version does not understand.
  return Array.isArray(stored) ? stored : [];
}

async function save(): Promise<SaveReply> {
  const session = buildSession(await readWindows(), Date.now());
  if (session.windows.length === 0) throw new Error("No normal window with tabs to save");
  const id = crypto.randomUUID();
  await browser.storage.local.set({
    [sessionKey(id)]: session,
    [LIST]: [...(await readList()), { id, savedAt: session.savedAt }],
  });
  return {
    id,
    savedAt: session.savedAt,
    windows: session.windows.length,
    tabs: session.windows.reduce((count, win) => count + win.tabs.length, 0),
  };
}

/** What makes two sessions differ. Titles and the active tab change too often to count. */
const content = (session: Session) =>
  JSON.stringify(
    session.windows.map(({ groups, tabs }) => ({
      groups,
      tabs: tabs.map(({ title: _title, active: _active, ...rest }) => rest),
    })),
  );

async function saveAutomatic(copies: number) {
  const session = buildSession(await readWindows(), Date.now());
  // A session that would restore nothing must not push out an older copy.
  if (planRestore(session).windows.length === 0) return;
  const list = await readList();
  const last = list.findLast((entry) => entry?.auto === true);
  if (last) {
    const key = sessionKey(last.id);
    const previous = parseSession((await browser.storage.local.get(key))[key]);
    if (previous && content(previous) === content(session)) return;
  }
  const id = crypto.randomUUID();
  const next: Entry[] = [...list, { id, savedAt: session.savedAt, auto: true }];
  const automatic = next.filter((entry) => entry?.auto === true);
  const old = new Set(automatic.slice(0, Math.max(0, automatic.length - copies)));
  // Written before anything is removed, so a failed write loses nothing.
  await browser.storage.local.set({
    [sessionKey(id)]: session,
    [LIST]: next.filter((entry) => !old.has(entry)),
  });
  if (old.size) await browser.storage.local.remove([...old].map((entry) => sessionKey(entry.id)));
}

/** Saves an automatic copy if the windows changed, and keeps only the newest `copies` of them. */
export const autoSave = (copies: number) => serial(() => saveAutomatic(copies));

export const sessionsSave: Feature = {
  id: "sessions-save",
  name: "Save windows as a session",
  description:
    "Saves all normal windows with their tabs, order, pinned tabs, groups and containers on this computer. Private windows are never saved.",
  category: "sessions",
  // "cookies" lets the container of each tab be saved.
  permissions: ["tabs", "cookies", "tabGroups"],
  messages: {
    "sessions-save/save": (_data, sender) => {
      if (sender.tab) throw new Error("Only extension pages can save a session");
      return serial(save);
    },
  },
  popup: {
    actions: [
      {
        id: "save",
        label: "Save all windows as a session",
        run: async () => {
          const { windows, tabs } = await send("sessions-save/save", null);
          return `Saved. Windows: ${windows}, tabs: ${tabs}.`;
        },
      },
    ],
  },
  start: () => {},
  stop: () => {},
};
