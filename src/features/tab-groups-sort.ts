import type { Feature } from "../core/feature";
import { send } from "../core/messaging";
import { type MessageKey, t } from "../shared/i18n";
import { type GroupSortKey, sortGroups } from "../shared/sort-tabs";
import { listGroups, requireTabGroups } from "../shared/tab-groups";

declare module "../core/messaging" {
  interface Messages {
    "tab-groups-sort/sort": (data: { windowId: number; by: GroupSortKey }) => string;
  }
}

async function sort(windowId: number, by: GroupSortKey) {
  const groups = (await listGroups()).filter((g) => g.windowId === windowId);
  const order = sortGroups(
    groups.map((g) => ({
      id: g.id,
      title: g.title,
      size: g.tabs.length,
      lastUsed: Math.max(...g.tabs.map((t) => t.lastAccessed ?? 0)),
    })),
    by,
  );
  // A group moves as a whole, so its tabs keep their order. Each one goes to the end in turn.
  for (const id of order) await browser.tabGroups.move(id, { index: -1 });
  return t("groupsSorted", order.length);
}

const action = (by: GroupSortKey, key: MessageKey) => ({
  id: `sort-${by}`,
  get label() {
    return t(key);
  },
  run: async () =>
    send("tab-groups-sort/sort", {
      windowId: (await browser.windows.getCurrent()).id as number,
      by,
    }),
});

export const tabGroupsSort: Feature = {
  id: "tab-groups-sort",
  get name() {
    return t("tabGroupsSortName");
  },
  get description() {
    return t("tabGroupsSortDescription");
  },
  category: "tabgroups",
  permissions: ["tabs", "tabGroups"],
  messages: {
    "tab-groups-sort/sort": ({ windowId, by }, sender) => {
      if (sender.tab) throw new Error("Only extension pages can sort groups");
      return sort(windowId, by);
    },
  },
  popup: {
    actions: [
      action("name", "sortGroupsByName"),
      action("lastUse", "sortGroupsByUse"),
      action("size", "sortGroupsBySize"),
    ],
  },
  start: requireTabGroups,
  stop: () => {},
};
