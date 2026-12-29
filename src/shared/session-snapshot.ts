import { t } from "./i18n";

// Versioned, JSON-safe session format plus the restore plan. Pure: no browser calls.

const COLORS = [
  "blue",
  "cyan",
  "grey",
  "green",
  "orange",
  "pink",
  "purple",
  "red",
  "yellow",
] as const;
type Color = (typeof COLORS)[number];

export type TabInput = Pick<
  browser.tabs.Tab,
  "index" | "url" | "title" | "pinned" | "active" | "groupId" | "cookieStoreId"
>;
type GroupInput = Pick<browser.tabGroups.TabGroup, "id" | "title" | "color" | "collapsed">;
export interface WindowInput {
  incognito: boolean;
  tabs?: TabInput[];
  groups: GroupInput[];
}

export interface SavedTab {
  url: string;
  title: string;
  pinned: boolean;
  active: boolean;
  cookieStoreId: string;
  /** Index into the window's `groups`, or null when ungrouped. */
  group: number | null;
}
export interface SavedGroup {
  title: string;
  color: Color;
  collapsed: boolean;
}
export interface SavedWindow {
  groups: SavedGroup[];
  tabs: SavedTab[];
}
export interface Session {
  version: 1;
  savedAt: number;
  windows: SavedWindow[];
}

export interface TabOptions {
  url: string;
  pinned: boolean;
  active: boolean;
  discarded: boolean;
  cookieStoreId: string;
  title?: string;
}
export interface RestoreGroup {
  title: string;
  color: Color;
  collapsed: boolean;
  /** Indexes into the window's planned `tabs`. */
  tabs: number[];
}
export interface RestoreWindow {
  /** Index of the window in the session. */
  sourceIndex: number;
  tabs: TabOptions[];
  groups: RestoreGroup[];
}
export interface SkippedTab {
  sourceIndex: number;
  url: string;
  title: string;
  reason: string;
}
export interface RestorePlan {
  windows: RestoreWindow[];
  skipped: SkippedTab[];
}

/** Saves every non-private window that has tabs, in tab order, with its groups. */
export function buildSession(windows: WindowInput[], now: number): Session {
  const saved: SavedWindow[] = [];
  for (const win of windows) {
    if (win.incognito || !win.tabs?.length) continue;
    const groupIndex = new Map(win.groups.map((g, i) => [g.id, i]));
    saved.push({
      groups: win.groups.map((g) => ({
        title: g.title ?? "",
        color: g.color,
        collapsed: g.collapsed,
      })),
      tabs: win.tabs
        .toSorted((a, b) => a.index - b.index)
        .map((t) => ({
          url: t.url ?? "",
          title: t.title ?? "",
          pinned: t.pinned,
          active: t.active,
          cookieStoreId: t.cookieStoreId ?? "firefox-default",
          // -1 is TAB_GROUP_ID_NONE, which never matches a saved group.
          group: groupIndex.get(t.groupId ?? -1) ?? null,
        })),
    });
  }
  return { version: 1, savedAt: now, windows: saved };
}

type Dict = Record<string, unknown>;
const isDict = (value: unknown): value is Dict =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string => (typeof value === "string" ? value : "");

function parseGroup(raw: unknown): SavedGroup {
  const g: Dict = isDict(raw) ? raw : {};
  return {
    title: str(g.title),
    color: COLORS.find((c) => c === g.color) ?? "grey",
    collapsed: g.collapsed === true,
  };
}

/** Turns stored data into a session, repairing bad fields; returns null when the shape is unusable. */
export function parseSession(value: unknown): Session | null {
  if (!isDict(value) || value.version !== 1 || !Array.isArray(value.windows)) return null;
  const windows: SavedWindow[] = [];
  for (const raw of value.windows) {
    if (!isDict(raw) || !Array.isArray(raw.tabs)) continue;
    // Keep groups even when broken, so the saved group indexes stay valid.
    const groups: SavedGroup[] = (Array.isArray(raw.groups) ? raw.groups : []).map(parseGroup);
    const tabs: SavedTab[] = raw.tabs.filter(isDict).map((t) => ({
      url: str(t.url),
      title: str(t.title),
      pinned: t.pinned === true,
      active: t.active === true,
      cookieStoreId: str(t.cookieStoreId) || "firefox-default",
      group:
        typeof t.group === "number" &&
        Number.isInteger(t.group) &&
        t.group >= 0 &&
        t.group < groups.length
          ? t.group
          : null,
    }));
    if (tabs.length > 0) windows.push({ groups, tabs });
  }
  const savedAt =
    typeof value.savedAt === "number" && Number.isFinite(value.savedAt) ? value.savedAt : 0;
  return { version: 1, savedAt, windows };
}

/** Returns the URL to open, or the reason Firefox cannot open it. */
function checkUrl(
  raw: string,
): { url: string; reason?: undefined } | { url?: undefined; reason: string } {
  if (raw === "") return { reason: t("urlMissing") };
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { reason: t("urlInvalid") };
  }
  if (parsed.href === "about:blank" || ["http:", "https:"].includes(parsed.protocol)) {
    return { url: parsed.href };
  }
  return { reason: t("urlNotOpenable", parsed.protocol) };
}

/**
 * Lists what to create per window and what to skip, with a reason. Pinned tabs are discarded too:
 * Firefox refuses discarded pinned tabs, so the restore creates them unpinned and pins them after.
 */
export function planRestore(session: Session): RestorePlan {
  const windows: RestoreWindow[] = [];
  const skipped: SkippedTab[] = [];
  session.windows.forEach((win, sourceIndex) => {
    const creatable: { tab: SavedTab; url: string }[] = [];
    for (const tab of win.tabs) {
      const check = checkUrl(tab.url);
      if (check.reason !== undefined)
        skipped.push({ sourceIndex, url: tab.url, title: tab.title, reason: check.reason });
      else creatable.push({ tab, url: check.url });
    }
    // A window with nothing to create is reported above, never created empty.
    if (creatable.length === 0) return;

    // Exactly one tab is active: the first saved active tab that can be created, else the first tab.
    const activeIndex = Math.max(
      0,
      creatable.findIndex((c) => c.tab.active),
    );
    const tabs: TabOptions[] = creatable.map(({ tab, url }, i) => {
      const active = i === activeIndex;
      // Firefox refuses to discard about: URLs, so those load right away.
      const discarded = !active && url !== "about:blank";
      return {
        url,
        pinned: tab.pinned,
        active,
        discarded,
        cookieStoreId: tab.cookieStoreId,
        ...(discarded && tab.title ? { title: tab.title } : {}),
      };
    });

    const groups: RestoreGroup[] = win.groups.map((g) => ({
      title: g.title,
      color: g.color,
      collapsed: g.collapsed,
      tabs: [],
    }));
    creatable.forEach(({ tab }, i) => {
      if (tab.group !== null && !tab.pinned) groups[tab.group]?.tabs.push(i);
    });

    windows.push({
      sourceIndex,
      tabs,
      groups: groups.filter((g) => g.tabs.length > 0),
    });
  });
  return { windows, skipped };
}
