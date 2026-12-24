/** Puts tabs into an existing group, or into a new group in a window. Needs no permission. */
export const groupTabs = (tabIds: number[], target: { groupId: number } | { windowId: number }) =>
  browser.tabs.group(
    "groupId" in target
      ? { tabIds, groupId: target.groupId }
      : { tabIds, createProperties: { windowId: target.windowId } },
  );
