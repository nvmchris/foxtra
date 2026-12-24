// Moving a tab to another window takes it out of its group. These put it back.
// Both need the `tabGroups` permission.

export interface KeptGroup {
  id: number;
  title: string;
  color: browser.tabGroups.Color;
  collapsed: boolean;
}

export const groupOf = async (groupId: number | undefined): Promise<KeptGroup | undefined> => {
  if (groupId === undefined || groupId === -1) return undefined;
  const { id, title, color, collapsed } = await browser.tabGroups.get(groupId);
  return { id, title: title ?? "", color, collapsed };
};

/**
 * Puts tabs of one window back into groups. Tabs join their group if it still has a tab there;
 * otherwise they get a new group with the old name, color and collapsed state.
 */
export async function restoreGroups(
  entries: { tabId: number; group?: KeptGroup }[],
  windowId: number,
) {
  // A moved tab may have landed in a neighbour's group: take it out first.
  for (const { tabId, group } of entries) {
    const groupId = (await browser.tabs.get(tabId)).groupId ?? -1;
    if (groupId !== -1 && groupId !== group?.id) await browser.tabs.ungroup(tabId);
  }
  const byGroup = new Map<number, { group: KeptGroup; tabIds: number[] }>();
  for (const { tabId, group } of entries) {
    if (!group) continue;
    const entry = byGroup.get(group.id) ?? { group, tabIds: [] };
    entry.tabIds.push(tabId);
    byGroup.set(group.id, entry);
  }
  for (const { group, tabIds } of byGroup.values()) {
    const now = await Promise.all(tabIds.map((id) => browser.tabs.get(id)));
    const loose = now.filter((t) => (t.groupId ?? -1) === -1).map((t) => t.id as number);
    if (!loose.length) continue;
    const kept = (await browser.tabs.query({ windowId })).find((t) => t.groupId === group.id);
    if (kept) {
      await browser.tabs.group({ tabIds: loose, groupId: group.id });
    } else {
      const groupId = await browser.tabs.group({ tabIds: loose, createProperties: { windowId } });
      const { title, color, collapsed } = group;
      await browser.tabGroups.update(groupId, { title, color, collapsed });
    }
  }
}
