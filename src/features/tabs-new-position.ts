import { type Feature, on } from "../core/feature";
import { getSetting, setting } from "../core/settings";
import { t } from "../shared/i18n";

type Where = "next" | "end" | "start";

export const where = setting<Where>(
  "tabs-new-position.where",
  "next",
  (value) => value === "next" || value === "end" || value === "start",
);

/**
 * Where the new tab goes: -1 for the end, the first slot after the pinned tabs for the start,
 * and right after the previously active tab otherwise. Pinned tabs always stay first.
 */
export function newTabIndex(mode: Where, pinned: number, previous: number): number {
  if (mode === "end") return -1;
  if (mode === "start") return pinned;
  return Math.max(previous + 1, pinned);
}

type Tab = browser.tabs.Tab;

const gone = (tabId: number) =>
  browser.tabs.get(tabId).then(
    () => false,
    () => true,
  );

async function place(tab: Tab) {
  // Only a tab the user opens: it is the active one. Background tabs are left alone.
  // shortcut: undo-close and window restore can look the same, and without the "tabs" permission
  // the URL cannot tell them apart; upgrade if that permission is ever added.
  if (tab.id === undefined || !tab.active || tab.pinned || (tab.groupId ?? -1) !== -1) return;
  const mode = await getSetting(where);
  // Read positions last: the event's copy of the tab may be outdated by now.
  const all = await browser.tabs.query({ windowId: tab.windowId });
  const current = all.find((other) => other.id === tab.id);
  if (!current) return;
  const others = all.filter((other) => other !== current);
  const pinned = others.filter((other) => other.pinned).length;
  // The previously active tab is the most recently accessed one that was left before this one
  // opened; tabs opened afterwards are newer.
  const opened = tab.lastAccessed ?? Number.POSITIVE_INFINITY;
  const previous = others.reduce<Tab | undefined>((best, other) => {
    const at = other.lastAccessed ?? -1;
    return at <= opened && at > (best?.lastAccessed ?? -1) ? other : best;
  }, undefined);
  if (mode === "next" && previous?.lastAccessed === undefined) return; // Cannot tell: do not move.
  // Positions count without the new tab, as `move` does. Never aim into the previous tab's group.
  const group = previous?.groupId ?? -1;
  const after =
    group === -1
      ? others.indexOf(previous as Tab)
      : others.findLastIndex((other) => other.groupId === group);
  const index = newTabIndex(mode, pinned, after);
  if (index === -1 ? current.index === others.length : current.index === index) return;
  try {
    const [moved] = [await browser.tabs.move(tab.id, { index })].flat();
    // Firefox puts a moved tab into its neighbour's group, even at the group's edge.
    if ((moved?.groupId ?? -1) !== -1) await browser.tabs.ungroup(tab.id);
  } catch (error) {
    if (await gone(tab.id)) return; // Closed before the move: nothing to do.
    throw error;
  }
}

// One at a time, so that each placement sees the result of the one before.
let queue: Promise<unknown> = Promise.resolve();

function enqueue(tab: Tab) {
  const done = queue.then(() => place(tab));
  queue = done.catch(() => {}); // The core logs the error; the queue goes on.
  return done;
}

/** Nothing to start or stop: the listener below is added and removed by the core. */
export const tabsNewPosition: Feature = {
  id: "tabs-new-position",
  get name() {
    return t("tabsNewPositionName");
  },
  get description() {
    return t("tabsNewPositionDescription");
  },
  category: "tabs",
  settings: [
    {
      setting: where,
      control: {
        type: "select",
        get label() {
          return t("tabsNewPositionLabel");
        },
        options: ["next", "end", "start"],
      },
    },
  ],
  listeners: [on(() => browser.tabs.onCreated, enqueue)],
  start() {},
  stop() {},
};
