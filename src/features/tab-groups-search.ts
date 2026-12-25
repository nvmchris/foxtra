import type { Feature } from "../core/feature";
import { send } from "../core/messaging";
import { listGroups, requireTabGroups } from "../shared/tab-groups";
import { searchItems } from "../shared/text-search";

declare module "../core/messaging" {
  interface Messages {
    "tab-groups-search/show": (data: { tabId: number }) => void;
  }
}

/** Grouped tabs that match every word, each with the name of its group. */
export function searchGroups(groups: Awaited<ReturnType<typeof listGroups>>, query: string) {
  const tabs = groups.flatMap((group) => group.tabs.map((tab) => ({ tab, group: group.name })));
  return searchItems(tabs, query, ({ tab, group }) => [tab.title, tab.url, group]);
}

async function render(el: HTMLElement) {
  const groups = await listGroups();
  const label = document.createElement("label");
  label.textContent = "Search tabs in groups";
  const input = document.createElement("input");
  input.type = "search";
  label.append(input);
  const status = document.createElement("p");
  status.className = "status";
  status.setAttribute("role", "status");
  const list = document.createElement("ul");
  input.addEventListener("input", () => {
    const found = input.value.trim() ? searchGroups(groups, input.value) : [];
    list.replaceChildren(
      ...found.map(({ tab, group }) => {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = `${tab.title || tab.url} (${group})`;
        button.addEventListener("click", () => {
          send("tab-groups-search/show", { tabId: tab.id as number }).catch(() => {
            status.textContent = "That tab is gone.";
          });
        });
        item.append(button);
        return item;
      }),
    );
    status.textContent = input.value.trim() ? `Results: ${found.length}` : "";
  });
  el.replaceChildren(label, status, list);
}

export const tabGroupsSearch: Feature = {
  id: "tab-groups-search",
  name: "Search in tab groups",
  description:
    "Finds tabs in your groups from the toolbar popup, and opens a collapsed group to show one.",
  category: "tabgroups",
  permissions: ["tabs", "tabGroups"],
  messages: {
    // In the background, because activating the tab can close the popup halfway.
    "tab-groups-search/show": async ({ tabId }, sender) => {
      if (sender.tab) throw new Error("Only extension pages can show a tab");
      const tab = await browser.tabs.get(tabId);
      if (tab.groupId !== undefined && tab.groupId >= 0) {
        await browser.tabGroups.update(tab.groupId, { collapsed: false });
      }
      await browser.tabs.update(tabId, { active: true });
      await browser.windows.update(tab.windowId as number, { focused: true });
    },
  },
  popup: { section: { title: "Search groups", render } },
  start: requireTabGroups,
  stop: () => {},
};
