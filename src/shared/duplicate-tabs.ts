/** Tab fields used for matching. Tab has no private flag, so the caller adds the window's `incognito`. */
export type DuplicateTab = Pick<
  browser.tabs.Tab,
  "id" | "url" | "cookieStoreId" | "pinned" | "windowId" | "index"
> & { incognito: boolean };

export interface DuplicateOptions {
  ignoreFragment: boolean;
}

/** Returns the comparable form of a http(s) URL, or null for blank, non-web or invalid values. */
export function normalizeUrl(raw: unknown, ignoreFragment: boolean): string | null {
  if (typeof raw !== "string") return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (ignoreFragment) url.hash = "";
  return url.href;
}

// Container and private state are part of the key, so those tabs never match.
function duplicateKey(tab: DuplicateTab, options: DuplicateOptions): string | null {
  const url = normalizeUrl(tab.url, options.ignoreFragment);
  if (url === null) return null;
  return JSON.stringify([tab.cookieStoreId ?? "", tab.incognito, url]);
}

/** Groups of two or more tabs with the same key, across all windows, in input order. */
export function findDuplicateGroups(
  tabs: readonly DuplicateTab[],
  options: DuplicateOptions,
): DuplicateTab[][] {
  const groups = new Map<string, DuplicateTab[]>();
  for (const tab of tabs) {
    const key = duplicateKey(tab, options);
    if (key === null) continue;
    const group = groups.get(key);
    if (group) group.push(tab);
    else groups.set(key, [tab]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

/** The tab to keep from a group: the first pinned tab, otherwise the first tab. */
export function chooseTabToKeep(group: readonly DuplicateTab[]): DuplicateTab | undefined {
  return group.find((tab) => tab.pinned) ?? group[0];
}

/** Copies that may be closed: the group minus the kept tab and every pinned tab. */
export function copiesToClose(group: readonly DuplicateTab[]): DuplicateTab[] {
  const keep = chooseTabToKeep(group);
  return group.filter((tab) => tab !== keep && !tab.pinned);
}

/** The first other open tab with the same key as a newly opened tab, if any. */
export function findExistingDuplicate(
  newTab: DuplicateTab,
  openTabs: readonly DuplicateTab[],
  options: DuplicateOptions,
): DuplicateTab | undefined {
  const key = duplicateKey(newTab, options);
  if (key === null) return undefined;
  return openTabs.find((tab) => tab.id !== newTab.id && duplicateKey(tab, options) === key);
}
