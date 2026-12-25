import type { Feature } from "../core/feature";
import { send } from "../core/messaging";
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
  return `Sorted groups: ${order.length}.`;
}

const action = (by: GroupSortKey, text: string) => ({
  id: `sort-${by}`,
  label: `Sort tab groups by ${text}`,
  run: async () =>
    send("tab-groups-sort/sort", {
      windowId: (await browser.windows.getCurrent()).id as number,
      by,
    }),
});

export const tabGroupsSort: Feature = {
  id: "tab-groups-sort",
  name: "Sort tab groups",
  description:
    "Sorts the tab groups of the window by name, last use or size, from the toolbar popup. The groups move behind the ungrouped tabs.",
  category: "tabgroups",
  permissions: ["tabs", "tabGroups"],
  messages: {
    "tab-groups-sort/sort": ({ windowId, by }, sender) => {
      if (sender.tab) throw new Error("Only extension pages can sort groups");
      return sort(windowId, by);
    },
  },
  popup: {
    actions: [action("name", "name"), action("lastUse", "last use"), action("size", "size")],
  },
  start: requireTabGroups,
  stop: () => {},
};
