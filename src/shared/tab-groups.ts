import { t } from "./i18n";

/** Puts tabs into an existing group, or into a new group in a window. Needs no permission. */
export const groupTabs = (tabIds: number[], target: { groupId: number } | { windowId: number }) =>
  browser.tabs.group(
    "groupId" in target
      ? { tabIds, groupId: target.groupId }
      : { tabIds, createProperties: { windowId: target.windowId } },
  );

/** Collapses a group. Needs the Tab groups permission. */
export const collapseGroup = (groupId: number) =>
  browser.tabGroups.update(groupId, { collapsed: true });

export function requireTabGroups() {
  if (!browser.tabGroups) throw new Error(t("noTabGroupsSupport"));
}

/** Every tab group with its tabs in strip order. */
export async function listGroups() {
  const [groups, tabs] = await Promise.all([browser.tabGroups.query({}), browser.tabs.query({})]);
  return groups.map((group) => ({
    ...group,
    name: group.title || t("unnamedGroup"),
    tabs: tabs.filter((t) => t.groupId === group.id).sort((a, b) => a.index - b.index),
  }));
}
