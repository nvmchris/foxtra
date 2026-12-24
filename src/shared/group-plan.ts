export type TabInfo = Pick<
  browser.tabs.Tab,
  "id" | "windowId" | "index" | "url" | "pinned" | "groupId" | "incognito"
>;
export type GroupInfo = Pick<
  browser.tabGroups.TabGroup,
  "id" | "windowId" | "title" | "color" | "collapsed"
>;
type Color = browser.tabGroups.Color;

export const GROUP_COLORS: readonly Color[] = [
  "blue",
  "cyan",
  "grey",
  "green",
  "orange",
  "pink",
  "purple",
  "red",
  "yellow",
];

// shortcut: no public suffix list, only co/com/org/net/gov/edu/ac before a 2-letter TLD and the shared hosts below; other suffixes merge, upgrade when a bundled public suffix list is allowed
const SECOND_LEVEL = new Set(["co", "com", "org", "net", "gov", "edu", "ac"]);
const SHARED_HOSTS = new Set(
  "appspot.com blogspot.com firebaseapp.com github.io gitlab.io herokuapp.com netlify.app pages.dev vercel.app web.app workers.dev".split(
    " ",
  ),
);

/** Registrable domain of an http(s) URL, or undefined for restricted, invalid or empty input. */
export function domainOf(url: string | undefined): string | undefined {
  let host: string;
  try {
    const parsed = new URL(url ?? "");
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    host = parsed.hostname.replace(/\.$/, "");
  } catch {
    return undefined;
  }
  if (!host) return undefined;
  const labels = host.split(".");
  if (labels.length <= 2 || /^[\d.]+$/.test(host) || host.includes(":")) return host;
  const last = labels[labels.length - 1];
  const threeLabels =
    SHARED_HOSTS.has(labels.slice(-2).join(".")) ||
    (SECOND_LEVEL.has(labels[labels.length - 2]) && last.length === 2);
  return labels.slice(threeLabels ? -3 : -2).join(".");
}

/** Stable color for a group name, so the same name always gets the same color. */
export function groupColor(name: string): Color {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return GROUP_COLORS[hash % GROUP_COLORS.length];
}

/** True when an automatic title may be written: the group has no title, or still has the one we wrote. */
export function mayRename(current: string | undefined, lastWritten: string | undefined): boolean {
  return !current || current === lastWritten;
}

export interface DomainPlan {
  windowId: number;
  incognito: boolean;
  domain: string;
  tabIds: number[];
  /** Existing group to join; absent means create a new group. */
  groupId?: number;
}

/**
 * Plans which ungrouped tabs join a group per window and domain. Invalid minTabs gives no plan.
 * With `owned` (group id to domain) only those groups are joined, whatever their tabs show now.
 * Without it, any group whose tabs all have the domain is.
 */
export function planDomainGroups(
  tabs: readonly TabInfo[],
  minTabs: number,
  owned?: ReadonlyMap<number, string>,
  /** What tabs are grouped by; `DomainPlan.domain` holds it. */
  keyOf: (url: string | undefined) => string | undefined = domainOf,
): DomainPlan[] {
  if (!Number.isInteger(minTabs) || minTabs < 1) return [];
  const bucket = (t: TabInfo, domain: string) => `${t.windowId}|${Boolean(t.incognito)}|${domain}`;

  // A group belongs to a domain only when every tab in it has that domain.
  const groupDomain = new Map<number, string | null>();
  const groupOf = new Map<string, number>();
  for (const t of tabs) {
    if (t.groupId === undefined || t.groupId < 0 || t.id === undefined || t.windowId === undefined)
      continue;
    const domain = keyOf(t.url) ?? null;
    const seen = groupDomain.get(t.groupId);
    groupDomain.set(t.groupId, seen === undefined || seen === domain ? domain : null);
  }
  for (const t of tabs) {
    if (t.groupId === undefined || t.groupId < 0 || t.windowId === undefined) continue;
    const domain = owned ? owned.get(t.groupId) : groupDomain.get(t.groupId);
    if (domain) groupOf.set(bucket(t, domain), t.groupId);
  }

  const plans = new Map<string, DomainPlan>();
  const counts = new Map<string, number>();
  for (const t of tabs) {
    if (t.id === undefined || t.windowId === undefined || t.pinned) continue;
    if (t.groupId !== undefined && t.groupId >= 0) continue;
    const domain = keyOf(t.url);
    if (!domain) continue;
    const key = bucket(t, domain);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    let plan = plans.get(key);
    if (!plan) {
      plan = { windowId: t.windowId, incognito: Boolean(t.incognito), domain, tabIds: [] };
      const groupId = groupOf.get(key);
      if (groupId !== undefined) plan.groupId = groupId;
      plans.set(key, plan);
    }
    plan.tabIds.push(t.id);
  }
  return [...plans]
    .filter(([key, plan]) => plan.groupId !== undefined || (counts.get(key) ?? 0) >= minTabs)
    .map(([, plan]) => plan);
}

export interface MergeSet {
  title: string;
  targetId: number;
  sourceIds: number[];
}

/** Groups that share a title (trimmed, case-sensitive) within the same private state. Target is the first in input order. */
export function findSameNameGroups(
  groups: readonly GroupInfo[],
  tabs: readonly TabInfo[],
): MergeSet[] {
  const privateOf = new Map<number, boolean>();
  for (const t of tabs) {
    if (t.groupId !== undefined && t.groupId >= 0 && !privateOf.has(t.groupId)) {
      privateOf.set(t.groupId, Boolean(t.incognito));
    }
  }
  const byTitle = new Map<string, { title: string; ids: number[] }>();
  for (const g of groups) {
    const title = (g.title ?? "").trim();
    const priv = privateOf.get(g.id);
    if (!title || priv === undefined) continue;
    const key = `${priv}|${title}`;
    const entry = byTitle.get(key) ?? { title, ids: [] };
    entry.ids.push(g.id);
    byTitle.set(key, entry);
  }
  return [...byTitle.values()]
    .filter((e) => e.ids.length > 1)
    .map((e) => ({ title: e.title, targetId: e.ids[0], sourceIds: e.ids.slice(1) }));
}

export interface UndoGroup {
  title: string;
  color: Color;
  collapsed: boolean;
  windowId: number;
  incognito: boolean;
  tabs: { id: number; index: number }[];
}

export interface MergePlan {
  targetId: number;
  /** Tabs to move into the target, in tab order. */
  tabIds: number[];
  /** True when a source group sits in another window; the user must confirm. */
  crossWindow: boolean;
  /** Saved before the merge; pass to planUndo to reverse it. */
  undo: UndoGroup[];
}

/** Plans moving the unpinned tabs of the source groups into the target. Pinned tabs stay where they are. */
export function planMerge(
  set: MergeSet,
  groups: readonly GroupInfo[],
  tabs: readonly TabInfo[],
): MergePlan {
  const target = groups.find((g) => g.id === set.targetId);
  const undo: UndoGroup[] = [];
  const tabIds: number[] = [];
  let crossWindow = false;
  for (const sourceId of set.sourceIds) {
    const source = groups.find((g) => g.id === sourceId);
    if (!source) continue;
    const members = tabs
      .filter((t) => t.groupId === sourceId && t.id !== undefined && !t.pinned)
      .sort((a, b) => a.index - b.index);
    if (members.length === 0) continue;
    if (target && source.windowId !== target.windowId) crossWindow = true;
    tabIds.push(...members.map((t) => t.id as number));
    undo.push({
      title: source.title ?? "",
      color: source.color,
      collapsed: source.collapsed,
      windowId: source.windowId,
      incognito: Boolean(members[0].incognito),
      tabs: members.map((t) => ({ id: t.id as number, index: t.index })),
    });
  }
  return { targetId: set.targetId, tabIds, crossWindow, undo };
}

export interface UndoStep {
  windowId: number;
  title: string;
  color: Color;
  collapsed: boolean;
  tabs: { id: number; index: number }[];
}

/** Plans re-creating each source group from the saved snapshot. liveWindowOf maps each still-open tab id to its window. */
export function planUndo(
  undo: readonly UndoGroup[],
  liveWindowOf: ReadonlyMap<number, number>,
): UndoStep[] {
  const steps: UndoStep[] = [];
  for (const group of undo) {
    const alive = group.tabs
      .filter((t) => liveWindowOf.has(t.id))
      .sort((a, b) => a.index - b.index);
    if (alive.length === 0) continue;
    // A group lives in one window: tabs the user moved elsewhere since the snapshot stay out.
    const windowId = liveWindowOf.get(alive[0].id) as number;
    steps.push({
      windowId,
      title: group.title,
      color: group.color,
      collapsed: group.collapsed,
      tabs: alive.filter((t) => liveWindowOf.get(t.id) === windowId),
    });
  }
  return steps;
}
