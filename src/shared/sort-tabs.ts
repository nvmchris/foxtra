export type TabSortKey = "title" | "domain" | "lastUse";
export type GroupSortKey = "name" | "lastUse" | "size";

export type SortableTab = Pick<
  browser.tabs.Tab,
  "title" | "url" | "pinned" | "lastAccessed" | "groupId"
> & {
  id: number;
};
export type SortableGroup = Pick<browser.tabGroups.TabGroup, "id" | "title"> & {
  size: number;
  lastUsed?: number;
};

const NO_GROUP = -1;
const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;
const time = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

/** Reversed host of a URL, e.g. "com.example.a"; undefined when the URL is missing or invalid. */
function reversedHost(url: unknown): string | undefined {
  try {
    const hostname = new URL(text(url) ?? "").hostname;
    return hostname ? hostname.split(".").reverse().join(".") : undefined;
  } catch {
    return undefined;
  }
}

/** Compares two optional values with `compare`; a missing value always sorts last. */
function compareLast<T>(
  a: T | undefined,
  b: T | undefined,
  compare: (x: T, y: T) => number,
): number {
  if (a === undefined) return b === undefined ? 0 : 1;
  if (b === undefined) return -1;
  return compare(a, b);
}

const byText = (x: string, y: string) => collator.compare(x, y);
const newestFirst = (x: number, y: number) => y - x;

function compareTabs(by: TabSortKey, a: SortableTab, b: SortableTab): number {
  if (by === "title") return compareLast(text(a.title), text(b.title), byText);
  if (by === "domain") return compareLast(reversedHost(a.url), reversedHost(b.url), byText);
  return compareLast(time(a.lastAccessed), time(b.lastAccessed), newestFirst);
}

/**
 * New order of all tab ids: pinned tabs first in their current order, then the rest sorted by `by`,
 * with each group's tabs kept together at the position of its first member.
 */
export function sortTabs(tabs: readonly SortableTab[], by: TabSortKey): number[] {
  const pinned = tabs.filter((tab) => tab.pinned).map((tab) => tab.id);
  const sorted = tabs.filter((tab) => !tab.pinned).sort((a, b) => compareTabs(by, a, b));
  const order: number[] = [];
  const placedGroups = new Set<number>();
  for (const tab of sorted) {
    const group = tab.groupId ?? NO_GROUP;
    if (group === NO_GROUP) {
      order.push(tab.id);
    } else if (!placedGroups.has(group)) {
      placedGroups.add(group);
      order.push(...sorted.filter((member) => member.groupId === group).map((member) => member.id));
    }
  }
  return [...pinned, ...order];
}

/** New order of group ids: name A-Z, size largest first, or last use most recent first. */
export function sortGroups(groups: readonly SortableGroup[], by: GroupSortKey): number[] {
  const compare = (a: SortableGroup, b: SortableGroup): number => {
    if (by === "name") return compareLast(text(a.title), text(b.title), byText);
    if (by === "size") return b.size - a.size;
    return compareLast(time(a.lastUsed), time(b.lastUsed), newestFirst);
  };
  return [...groups].sort(compare).map((group) => group.id);
}

/** Saved tab order with the tabs that are no longer open removed. */
export function restoreOrder(savedIds: readonly number[], openIds: ReadonlySet<number>): number[] {
  return savedIds.filter((id) => openIds.has(id));
}
