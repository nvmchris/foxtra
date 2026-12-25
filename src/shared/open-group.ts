import { groupTabs } from "./tab-groups";

export interface LinkTab {
  url: string;
  title?: string;
}

/**
 * Opens the addresses as one new group, in order, without loading web pages yet. Addresses
 * Firefox does not let an extension open are skipped. Returns what to tell the user.
 */
export async function openAsGroup(
  windowId: number,
  title: string,
  color: browser.tabGroups.Color,
  tabs: readonly LinkTab[],
): Promise<string> {
  const ids: number[] = [];
  for (const tab of tabs) {
    const discarded = /^https?:/i.test(tab.url);
    try {
      const made = await browser.tabs.create({
        windowId,
        url: tab.url,
        active: false,
        // Firefox takes a title only for a tab that is not loaded.
        ...(discarded ? { discarded, title: tab.title || tab.url } : {}),
      });
      if (made.id !== undefined) ids.push(made.id);
    } catch {
      // Counted as skipped below.
    }
  }
  if (ids.length === 0) throw new Error("None of the addresses can be opened");
  const groupId = await groupTabs(ids, { windowId });
  await browser.tabGroups.update(groupId, { title, color });
  const skipped = tabs.length - ids.length;
  return `Opened. Tabs: ${ids.length}${skipped ? `, skipped: ${skipped}` : ""}.`;
}
