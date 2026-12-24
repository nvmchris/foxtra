import type { Feature } from "../core/feature";
import { send } from "../core/messaging";
import { buildSession, type WindowInput } from "../shared/session-snapshot";

// One key per session, plus a list of them. A save adds a key and rewrites the list in one
// set call, so a failed write leaves earlier sessions untouched.
export const LIST = "sessions-save.list";
export const sessionKey = (id: string) => `sessions-save.session.${id}`;

interface Entry {
  id: string;
  savedAt: number;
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

async function save(): Promise<SaveReply> {
  const session = buildSession(await readWindows(), Date.now());
  if (session.windows.length === 0) throw new Error("No normal window with tabs to save");
  const id = crypto.randomUUID();
  const stored = (await browser.storage.local.get(LIST))[LIST];
  // Existing entries are kept as they are, even ones this version does not understand.
  const list: Entry[] = Array.isArray(stored) ? stored : [];
  await browser.storage.local.set({
    [sessionKey(id)]: session,
    [LIST]: [...list, { id, savedAt: session.savedAt }],
  });
  return {
    id,
    savedAt: session.savedAt,
    windows: session.windows.length,
    tabs: session.windows.reduce((count, win) => count + win.tabs.length, 0),
  };
}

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
