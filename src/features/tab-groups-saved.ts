import type { Feature } from "../core/feature";
import { type MessageHandlers, send } from "../core/messaging";
import { renderRows } from "../popup/rows";
import { t } from "../shared/i18n";
import { type LinkTab, openAsGroup } from "../shared/open-group";
import { listGroups, requireTabGroups } from "../shared/tab-groups";

const ID = "tab-groups-saved";
const KEY = `${ID}.list`;

export interface SavedGroup {
  id: string;
  title: string;
  color: browser.tabGroups.Color;
  tabs: LinkTab[];
}

declare module "../core/messaging" {
  interface Messages {
    "tab-groups-saved/save": (data: { groupId: number }) => string;
    "tab-groups-saved/open": (data: { id: string; windowId: number }) => string;
    "tab-groups-saved/delete": (data: { id: string }) => string;
  }
}

const read = async (): Promise<SavedGroup[]> => {
  const stored = (await browser.storage.local.get(KEY))[KEY];
  return Array.isArray(stored) ? (stored as SavedGroup[]) : [];
};

// Writes run one after another, so two never read the same list and lose an entry.
let queue: Promise<unknown> = Promise.resolve();
const change = (next: (list: SavedGroup[]) => SavedGroup[]) => {
  const run = queue.then(async () => browser.storage.local.set({ [KEY]: next(await read()) }));
  queue = run.catch(() => {});
  return run;
};

async function save(groupId: number) {
  const group = (await listGroups()).find((g) => g.id === groupId);
  if (!group?.tabs.length) throw new Error(t("groupGone"));
  if (group.tabs.some((t) => t.incognito)) throw new Error(t("groupPrivate"));
  const entry: SavedGroup = {
    id: crypto.randomUUID(),
    title: group.title ?? "",
    color: group.color,
    tabs: group.tabs.map((t) => ({ url: t.url ?? "", title: t.title })),
  };
  await change((list) => [...list, entry]);
  return t("groupSaved", entry.tabs.length);
}

const messages: MessageHandlers = {
  "tab-groups-saved/save": ({ groupId }, sender) => {
    if (sender.tab) throw new Error("Only extension pages can save a group");
    return save(groupId);
  },
  "tab-groups-saved/open": async ({ id, windowId }, sender) => {
    if (sender.tab) throw new Error("Only extension pages can open a group");
    const saved = (await read()).find((g) => g.id === id);
    if (!saved) throw new Error(t("savedGroupGone"));
    return openAsGroup(windowId, saved.title, saved.color, saved.tabs);
  },
  "tab-groups-saved/delete": async ({ id }, sender) => {
    if (sender.tab) throw new Error("Only extension pages can delete a group");
    await change((list) => list.filter((g) => g.id !== id));
    return t("deleted");
  },
};

async function openRows() {
  const groups = await listGroups();
  return groups
    .filter((g) => !g.tabs.some((t) => t.incognito))
    .map((g) => ({
      name: g.name,
      buttons: [{ label: t("save"), run: () => send("tab-groups-saved/save", { groupId: g.id }) }],
    }));
}

async function savedRows() {
  const windowId = (await browser.windows.getCurrent()).id as number;
  return (await read()).map(({ id, title, tabs }) => ({
    name: t("savedGroupRow", title || t("unnamedGroup"), tabs.length),
    buttons: [
      { label: t("open"), run: () => send("tab-groups-saved/open", { id, windowId }) },
      { label: t("delete"), confirm: true, run: () => send("tab-groups-saved/delete", { id }) },
    ],
  }));
}

export const tabGroupsSaved: Feature = {
  id: ID,
  get name() {
    return t("tabGroupsSavedName");
  },
  get description() {
    return t("tabGroupsSavedDescription");
  },
  category: "tabgroups",
  permissions: ["tabs", "tabGroups"],
  messages,
  popup: {
    section: {
      get title() {
        return t("tabGroupsSavedTitle");
      },
      // One list, so that a group appears among the saved ones as soon as it is saved.
      render: (el) =>
        renderRows(
          el,
          async () => [...(await openRows()), ...(await savedRows())],
          t("noTabGroupsYet"),
        ),
    },
  },
  start: requireTabGroups,
  // Saved groups are the user's data and stay.
  stop: () => {},
};
