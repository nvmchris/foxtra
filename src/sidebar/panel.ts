import { reportError } from "../core/errors";
import { type Feature, on } from "../core/feature";
import { features } from "../core/features";
import { enableFeature } from "../core/permissions";
import { getSetting } from "../core/settings";
import { isStateKey, readStatus } from "../core/state";
import { clampRowHeight, rowHeight, sidebarCompact } from "../features/sidebar-compact";
import { sidebarContainers } from "../features/sidebar-containers";
import { sidebarContextMenu } from "../features/sidebar-context-menu";
import { sidebarPreviews } from "../features/sidebar-previews";
import { sidebarTabGroups } from "../features/sidebar-tab-groups";
import { tabSidebar } from "../features/tab-sidebar";
import { groupTabs } from "../shared/tab-groups";
import { parentsFromOpeners } from "../shared/tab-tree";
import { closeTabs } from "./close";
import { applyCompact } from "./compact";
import { type Containers, watchContainers } from "./containers";
import { watchGroups } from "./groups";
import {
  announcer,
  coalesce,
  differences,
  type Groups,
  handle,
  headerId,
  isFiltering,
  type TabEvent,
  type TabFilter,
  type TabInfo,
  TabListModel,
  type TabRow,
  type ViewRow,
} from "./model";
import { keyTarget, planMove, type Where } from "./move";
import { watchPreviews } from "./preview";
import { Selection } from "./selection";
import { closeMenu, initTabMenu } from "./tab-menu";

// The only file that touches the DOM. The rules live in model.ts and selection.ts.
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const list = $<HTMLElement>("list");
const pinnedList = $<HTMLDivElement>("pinned");
const tabList = $<HTMLDivElement>("tabs");
const message = $<HTMLParagraphElement>("message");
const action = $<HTMLButtonElement>("action");
const query = $<HTMLInputElement>("query");
const audibleToggle = $<HTMLButtonElement>("audible");
const pinnedToggle = $<HTMLButtonElement>("pinned-only");
const clearButton = $<HTMLButtonElement>("clear");
const count = $<HTMLParagraphElement>("count");

const bulk = $<HTMLElement>("bulk");
const selectedCount = $<HTMLSpanElement>("selected-count");
const pinSelected = $<HTMLButtonElement>("pin-selected");
const closeSelected = $<HTMLButtonElement>("close-selected");
const clearSelection = $<HTMLButtonElement>("clear-selection");

const notice = $<HTMLParagraphElement>("notice");
const closeAnyway = $<HTMLButtonElement>("close-anyway");

const windowId = (await browser.windows.getCurrent()).id ?? -1;
const model = new TabListModel();
const selection = new Selection();
const rows = new Map<number, HTMLDivElement>();
// The one button that is in the Tab order (roving tabindex), so 1000 rows are one tab stop.
let stop: HTMLElement | undefined;
// The view the DOM shows.
let painted: ViewRow[] = [];
let enabledList: Feature[] = [];
let onAction: (() => void) | undefined;
let removers: ((() => void) | undefined)[] | undefined;
let chain: Promise<unknown> = Promise.resolve();
let refreshes: Promise<unknown> = Promise.resolve();
let filter: TabFilter = { text: "", audible: false, pinned: false };
let groups: Groups = new Map();
let stopGroups: (() => void) | undefined;
let stopPreviews: (() => void) | undefined;
let containers: Containers = new Map();
let stopContainers: (() => void) | undefined;
const searchLater = coalesce(refilter, 200);
const sayCount = announcer((text) => {
  count.textContent = text;
}, 500);

// Parent links survive a restart. Each tab gets a random key in its tab data, and a child stores its
// parent's key. sessions.setTabValue keeps tab data in the session store, which restores it with the tab.
const LINK = "tree";
interface Link {
  key: string;
  parent?: string;
}
const keys = new Map<number, string>();

const isLink = (value: unknown): value is Link => {
  const link = value as Partial<Link> | null | undefined;
  return (
    typeof link?.key === "string" && (link.parent === undefined || typeof link.parent === "string")
  );
};

/** Stores a tab's key and its parent's, which is none for a top level tab. */
function save(tabId: number, parentId?: number) {
  const key = keys.get(tabId);
  if (!key) return;
  const parent = parentId === undefined ? undefined : keys.get(parentId);
  const link: Link = parent === undefined ? { key } : { key, parent };
  browser.sessions
    .setTabValue(tabId, LINK, link)
    .catch((error) => reportError("tab-sidebar", "save the tab tree", error));
}

/** Gives a new tab its key and stores its link to the tab that opened it. */
function remember(tabId: number, parentId?: number) {
  keys.set(tabId, crypto.randomUUID());
  save(tabId, parentId);
}

/**
 * Links a new tab and returns its parent. A reopened or restored tab brings its stored link. A
 * duplicate brings a copy of another tab's, which is not its own.
 */
async function linkNew(tab: browser.tabs.Tab): Promise<number | undefined> {
  const id = tab.id ?? -1;
  const link = await browser.sessions.getTabValue(id, LINK).catch(() => undefined);
  if (!isLink(link) || [...keys].some(([other, key]) => other !== id && key === link.key)) {
    remember(id, tab.openerTabId);
    return tab.openerTabId;
  }
  keys.set(id, link.key);
  return [...keys].find(([, key]) => key === link.parent)?.[0];
}

const toInfo = (tab: browser.tabs.Tab): TabInfo => ({
  id: tab.id ?? -1,
  index: tab.index,
  pinned: tab.pinned === true,
  active: tab.active === true,
  audible: tab.audible === true,
  title: tab.title ?? "",
  url: tab.url ?? "",
  groupId: tab.groupId,
  cookieStoreId: tab.cookieStoreId,
});

/** Tab data changes run one after another, so an event never overtakes the first load. */
const queue = (job: () => unknown) => {
  chain = chain
    .then(job)
    .catch((error) => reportError("tab-sidebar", "update the tab list", error));
};

const paint = (row: ViewRow, item: HTMLDivElement) => {
  const button = item.firstElementChild as HTMLElement;
  const toggle = button.nextElementSibling as HTMLElement;
  const label = row.title || row.url || "Untitled";
  if (button.textContent !== label) button.textContent = label;
  if (row.active) button.setAttribute("aria-current", "true");
  else button.removeAttribute("aria-current");
  button.setAttribute("aria-selected", String(selection.has(row.id)));
  button.setAttribute("aria-level", String(row.depth + 1));
  if (row.expandable) button.setAttribute("aria-expanded", String(row.expanded));
  else button.removeAttribute("aria-expanded");
  if (row.color) {
    button.dataset.group = "";
    button.draggable = false;
    button.style.setProperty("--group", row.color);
    button.setAttribute("aria-label", `Tab group ${label}, ${row.color}`);
    button.removeAttribute("aria-selected");
  }
  const sign = row.expandable ? (row.expanded ? "▾" : "▸") : "";
  if (toggle.textContent !== sign) toggle.textContent = sign;
  item.style.setProperty("--depth", String(row.depth));
  // A hidden row cannot hold the focus, so it goes to the filter field.
  if (row.hidden && isFiltering(filter) && item.contains(document.activeElement)) query.focus();
  item.hidden = row.hidden;
  paintContainer(row, item);
};

/** The name is text, so it shows without the color; the description makes it read out. */
function paintContainer(row: TabRow, item: HTMLDivElement) {
  const button = item.firstElementChild as HTMLButtonElement;
  const label = item.lastElementChild as HTMLSpanElement;
  const container = containers.get(row.cookieStoreId ?? "");
  label.hidden = !container;
  if (!container) {
    button.removeAttribute("aria-describedby");
    return;
  }
  button.setAttribute("aria-describedby", label.id);
  if (label.textContent !== container.name) label.textContent = container.name;
  label.style.setProperty("--container", container.color);
}

function setContainers(next: Containers) {
  containers = next;
  for (const [id, item] of rows) {
    const row = model.get(id);
    if (row) paintContainer(row, item);
  }
}

/** Runs while the feature is on and the tab list is shown. */
function syncContainers(wanted: boolean) {
  if (wanted && !stopContainers) stopContainers = watchContainers(setContainers);
  if (!wanted && stopContainers) {
    stopContainers();
    stopContainers = undefined;
    setContainers(new Map());
  }
}

/** Shows the action bar while anything is selected, and keeps its labels in step. */
function bar() {
  const hide = selection.size === 0;
  // A button that is about to be hidden must not keep the focus; send it to the row instead.
  if (hide && bulk.contains(document.activeElement)) stop?.focus();
  bulk.hidden = hide;
  if (hide) return;
  const ids = selection.list();
  selectedCount.textContent = `${ids.length} selected`;
  pinSelected.textContent = ids.every((id) => model.get(id)?.pinned) ? "Unpin" : "Pin";
}

/** The visible tabs from top to bottom: what selections, ranges and actions walk over. */
const visibleIds = () =>
  model
    .view()
    .filter((row) => !row.hidden && row.id >= 0)
    .map((row) => row.id);

/** Puts the rows in tree order inside each list. Moves only the rows that are out of place. */
function reorder(view: ViewRow[]) {
  // Moving a row drops its focus.
  const focused = list.contains(document.activeElement) ? document.activeElement : null;
  const next = new Map<HTMLElement, Element | null>([
    [pinnedList, pinnedList.firstElementChild],
    [tabList, tabList.firstElementChild],
  ]);
  for (const row of view) {
    const item = rows.get(row.id);
    if (!item) continue;
    const parent = row.pinned ? pinnedList : tabList;
    // A row that changes lists must not stay behind as the place to insert in the old one.
    for (const [other, cursor] of next)
      if (cursor === item && other !== parent) next.set(other, item.nextElementSibling);
    const at = next.get(parent) ?? null;
    if (item === at) next.set(parent, item.nextElementSibling);
    else parent.insertBefore(item, at);
  }
  if (focused && focused !== document.activeElement) (focused as HTMLElement).focus();
}

function setStop(button: HTMLElement | undefined) {
  if (stop && stop !== button) stop.tabIndex = -1;
  stop = button;
  if (button) button.tabIndex = 0;
}

function ensureStop(view: ViewRow[] = model.view()) {
  if (stop?.isConnected && !stop.parentElement?.hidden) return;
  const visible = view.filter((row) => !row.hidden);
  const id = (visible.find((row) => row.active) ?? visible[0])?.id;
  setStop(id === undefined ? undefined : (rows.get(id)?.firstElementChild as HTMLElement));
}

const focusRow = (id: number | undefined) => {
  const button = id === undefined ? undefined : rows.get(id)?.firstElementChild;
  if (!(button instanceof HTMLElement)) return;
  setStop(button);
  button.focus();
};

function setGroups(next: Groups) {
  const focused = document.activeElement?.closest<HTMLElement>(".tab");
  groups = next;
  show(model.setGroups(next));
  // A group collapsed elsewhere may have hidden the focused tab: its header takes over.
  const id = Number(focused?.dataset.id);
  const groupId = model.get(id)?.groupId;
  if (focused?.parentElement?.hidden && groupId !== undefined) focusRow(headerId(groupId));
}

/** Runs while the feature is on and the tab list is shown. */
function syncGroups(wanted: boolean) {
  if (wanted && !stopGroups) stopGroups = watchGroups(windowId, setGroups);
  if (!wanted && stopGroups) {
    stopGroups();
    stopGroups = undefined;
    setGroups(new Map());
  }
}

/** The browser holds the collapsed state; the change comes back as a tabGroups event. */
function toggleGroup(id: number) {
  for (const [groupId, group] of groups) {
    if (headerId(groupId) !== id) continue;
    browser.tabGroups
      .update(groupId, { collapsed: !group.collapsed })
      .catch((error) => reportError("sidebar-tab-groups", "collapse a group", error));
  }
}

/** Runs while the feature is active, which means it has its permissions, and the list is shown. */
function syncPreviews(wanted: boolean) {
  if (wanted) stopPreviews ??= watchPreviews(list);
  else {
    stopPreviews?.();
    stopPreviews = undefined;
  }
}

/** Redraws only the rows the model reports as changed. */
function show(ids: Set<number>) {
  const view = model.view();
  const byId = new Map(view.map((row) => [row.id, row]));
  for (const id of differences(painted, view)) ids.add(id);
  painted = view;
  // Group headers are not tabs, so no model change names them: repaint all of them.
  for (const id of rows.keys()) if (id < 0 && !byId.has(id)) ids.add(id);
  for (const row of view) if (row.id < 0) ids.add(row.id);
  // Only rows on screen stay selected, so no action reaches a tab the user cannot see.
  for (const id of selection.list()) {
    if (byId.get(id)?.hidden === false) continue;
    for (const changed of selection.drop(id)) ids.add(changed);
  }
  for (const id of ids) {
    const row = byId.get(id);
    const item = rows.get(id);
    if (!row) {
      if (item) {
        const button = item.firstElementChild as HTMLElement;
        const hadFocus = document.activeElement === button;
        if (stop === button) setStop(undefined);
        rows.delete(id);
        item.remove();
        if (hadFocus) {
          ensureStop();
          stop?.focus();
        }
      }
      continue;
    }
    paint(row, item ?? createRow(id));
  }
  reorder(view);
  ensureStop(view);
  bar();
  if (filter.text.trim() && [...ids].some((id) => id >= 0)) searchLater();
  if (isFiltering(filter)) announce(view);
}

function announce(view = model.view()) {
  const shown = view.filter((row) => !row.hidden && row.id >= 0).length;
  const text = `${shown} matching ${shown === 1 ? "tab" : "tabs"}`;
  const activeHidden = view.some((row) => row.active && row.hidden);
  sayCount(activeHidden ? `${text}, active tab hidden` : text);
}

function readFilter(): TabFilter {
  return {
    text: query.value,
    audible: audibleToggle.getAttribute("aria-pressed") === "true",
    pinned: pinnedToggle.getAttribute("aria-pressed") === "true",
  };
}

/** Searches again. The rows stay in place; only `hidden` changes. */
function refilter() {
  searchLater.cancel();
  show(model.search(filter));
  // show() asks for another search after a text filter change; this one is it.
  searchLater.cancel();
  if (!isFiltering(filter)) sayCount("");
}

function applyFilter() {
  filter = readFilter();
  clearButton.hidden = !isFiltering(filter);
  refilter();
}

function clearFilter() {
  query.value = "";
  audibleToggle.setAttribute("aria-pressed", "false");
  pinnedToggle.setAttribute("aria-pressed", "false");
  applyFilter();
  query.focus();
}

function createRow(id: number): HTMLDivElement {
  const item = document.createElement("div");
  item.className = "row";
  item.setAttribute("role", "none");
  // Not a <button>: Firefox does not start a drag on one reliably (bug 568313).
  const button = document.createElement("div");
  button.draggable = true;
  button.className = "tab";
  button.setAttribute("role", "treeitem");
  button.dataset.id = String(id);
  button.tabIndex = -1;
  const toggle = document.createElement("span");
  toggle.className = "toggle";
  toggle.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.className = "container";
  label.id = `container-${id}`;
  label.hidden = true;
  item.append(button, toggle, label);
  rows.set(id, item);
  return item;
}

/** Collapses or expands a branch. If focus was in a row that is now hidden, it goes to the branch. */
function flip(id: number) {
  if (id < 0) return toggleGroup(id);
  const hadFocus = list.contains(document.activeElement);
  show(model.toggle(id));
  if (hadFocus && !list.contains(document.activeElement)) focusRow(id);
}

function clear() {
  model.load([]);
  painted = [];
  keys.clear();
  rows.clear();
  pinnedList.replaceChildren();
  tabList.replaceChildren();
  setStop(undefined);
  selection.clear();
  bar();
  tell("", []);
  searchLater.cancel();
  sayCount("");
}

async function load() {
  const tabs = await browser.tabs.query({ windowId });
  const stored = await Promise.all(
    tabs.map((tab) => browser.sessions.getTabValue(tab.id ?? -1, LINK).catch(() => undefined)),
  );
  const byKey = new Map<string, number>();
  const restored = new Map<number, Link>();
  tabs.forEach((tab, at) => {
    const link = stored[at];
    if (tab.id === undefined || !isLink(link) || byKey.has(link.key)) return;
    keys.set(tab.id, link.key);
    byKey.set(link.key, tab.id);
    restored.set(tab.id, link);
  });
  const parents = new Map<number, number>();
  for (const [id, link] of restored) {
    const parent = link.parent === undefined ? undefined : byKey.get(link.parent);
    if (parent !== undefined && parent !== id) parents.set(id, parent);
  }
  // Tabs with no stored link are new to the sidebar: the browser's opener is all there is.
  const fresh = tabs.flatMap((tab) =>
    tab.id === undefined || restored.has(tab.id)
      ? []
      : [{ id: tab.id, openerTabId: tab.openerTabId }],
  );
  for (const [child, parent] of parentsFromOpeners(fresh)) parents.set(child, parent);
  // Every key must exist before the links are stored, because a parent may be listed after its child.
  for (const { id } of fresh) if (!keys.has(id)) keys.set(id, crypto.randomUUID());
  for (const { id } of fresh) save(id, parents.get(id));
  show(model.load(tabs.map(toInfo), parents));
  if (isFiltering(filter)) refilter();
}

const send = (event: TabEvent) => queue(() => show(handle(model, windowId, event)));

/** A tab that appeared in this window, under the tab that opened it (none if it was moved in). */
function adopt(tab: browser.tabs.Tab, parentId: number | undefined) {
  const changed = handle(model, windowId, {
    type: "created",
    windowId: tab.windowId ?? -1,
    tab: toInfo(tab),
  });
  if (tab.windowId === windowId) {
    for (const id of model.setParent(tab.id ?? -1, parentId)) changed.add(id);
  }
  show(changed);
}

// Listeners are added only while the feature is on (see start and stopTabs).
const listeners = [
  on(
    () => browser.tabs.onCreated,
    (tab: browser.tabs.Tab) => {
      queue(async () => adopt(tab, tab.windowId === windowId ? await linkNew(tab) : undefined));
    },
  ),
  on(
    () => browser.tabs.onRemoved,
    (tabId: number, info: { windowId: number }) => {
      // Queued, so that a key being linked right now is dropped too.
      queue(() => keys.delete(tabId));
      send({ type: "removed", windowId: info.windowId, tabId });
    },
  ),
  on(
    () => browser.tabs.onMoved,
    (tabId: number, info: { windowId: number; toIndex: number }) =>
      send({ type: "moved", windowId: info.windowId, tabId, toIndex: info.toIndex }),
  ),
  on(
    () => browser.tabs.onActivated,
    (info: { windowId: number; tabId: number }) =>
      send({ type: "activated", windowId: info.windowId, tabId: info.tabId }),
  ),
  // A tab that moved in from another window is fetched first, because the event has no title.
  on(
    () => browser.tabs.onAttached,
    (tabId: number, info: { newWindowId: number }) =>
      queue(async () => {
        const tab = await browser.tabs.get(tabId).catch(() => undefined);
        if (!tab) return;
        if (info.newWindowId === windowId) remember(tabId);
        adopt(tab, undefined);
      }),
  ),
  on(
    () => browser.tabs.onDetached,
    (tabId: number, info: { oldWindowId: number }) => {
      keys.delete(tabId);
      send({ type: "removed", windowId: info.oldWindowId, tabId });
    },
  ),
  on(
    () => browser.tabs.onUpdated,
    (_tabId: number, changes: { pinned?: boolean }, tab: browser.tabs.Tab) =>
      send({
        type: "updated",
        windowId: tab.windowId ?? -1,
        tab: toInfo(tab),
        pinnedChanged: "pinned" in changes,
      }),
    { windowId, properties: ["title", "url", "audible", "pinned", "groupId"] },
  ),
];

function start() {
  if (removers) return;
  removers = listeners.map((listener) => listener.attach(listener.handler));
  list.hidden = false;
  message.hidden = true;
  action.hidden = true;
  queue(load);
}

function stopTabs() {
  if (!removers) return;
  closeMenu(false);
  for (const remove of removers) remove?.();
  removers = undefined;
  list.hidden = true;
  queue(clear);
}

function say(text: string, label?: string, onClick?: () => void) {
  stopTabs();
  message.textContent = text;
  message.hidden = false;
  action.hidden = label === undefined;
  action.textContent = label ?? "";
  onAction = onClick;
}

// Called from the button's click handler; enableFeature asks for the permission synchronously.
function turnOn() {
  enableFeature(tabSidebar, enabledList).then((result) => {
    if (!result.ok) message.textContent = result.reason;
  });
}

async function refresh() {
  const statuses = await readStatus(features);
  enabledList = features.filter((f) => statuses.some((s) => s.id === f.id && s.active));
  const compact = statuses.some((s) => s.id === sidebarCompact.id && s.active);
  // A failed read must not keep the status below from being shown.
  const height = await getSetting(rowHeight).catch((error) => {
    reportError("sidebar-compact", "read the row height", error);
    return rowHeight.defaultValue;
  });
  applyCompact(document.documentElement, compact, clampRowHeight(height));
  const isOn = (feature: { id: string }) => enabledList.some((f) => f.id === feature.id);
  syncGroups(isOn(sidebarTabGroups) && isOn(tabSidebar));
  syncPreviews(isOn(sidebarPreviews) && isOn(tabSidebar));
  const status = statuses.find((s) => s.id === tabSidebar.id);
  if (!status) return;
  if (status.active) return start();
  if (!status.enabled) {
    say("Tab sidebar is off. Turn it on to see your tabs here.", "Turn on tab sidebar", turnOn);
  } else if (status.missing.permissions.length) {
    say("Tab sidebar needs access to your tabs.", "Grant tab access", turnOn);
  } else if (status.conflict) {
    say(status.conflict);
  } else {
    say("Foxtra is in safe mode, so no feature runs.");
  }
}

const refreshLater = () => {
  refreshes = refreshes
    .then(refresh)
    .catch((error) => reportError("tab-sidebar", "read the feature state", error));
};

let waiting: number[] = [];

/** Says what happened, and offers to close the tabs that need a yes. */
function tell(message: string, ids: number[]) {
  notice.textContent = message;
  waiting = ids;
  if (!ids.length && document.activeElement === closeAnyway) stop?.focus();
  closeAnyway.hidden = !ids.length;
}

function close(ids: number[], agreed = false) {
  closeTabs(ids, agreed).then(
    (result) => tell(result.message, result.waiting),
    (error) => {
      tell("Could not close. No tabs were closed.", []);
      reportError("tab-sidebar", "close tabs", error);
    },
  );
}

list.addEventListener("click", (event) => {
  const target = event.target as Element;
  const button = target.closest<HTMLElement>(".tab");
  if (!button) {
    const toggle = target.closest("span.toggle");
    if (toggle) flip(Number((toggle.previousElementSibling as HTMLElement).dataset.id));
    return;
  }
  const id = Number(button.dataset.id);
  if (id < 0) return toggleGroup(id);
  // Shift and Ctrl or Cmd only change the selection; a plain click also activates the tab.
  if (event.shiftKey) {
    show(selection.range(visibleIds(), id));
  } else if (event.ctrlKey || event.metaKey) {
    show(selection.toggle(id));
  } else {
    show(selection.replace(id));
    browser.tabs
      .update(id, { active: true })
      .catch((error) => reportError("tab-sidebar", "activate a tab", error));
  }
});

list.addEventListener("focusin", (event) => {
  const button = (event.target as Element).closest<HTMLElement>(".tab");
  if (button) setStop(button);
});

/** Moves these tabs and their branches. Returns false if they cannot go there. */
function moveTabs(ids: number[], targetId: number, where: Where): boolean {
  const plan = planMove(model.view(), model.ids(), ids, targetId, where);
  if (!plan) return false;
  const changed = new Set<number>();
  for (const id of plan.roots) {
    for (const row of model.setParent(id, plan.parentId)) changed.add(row);
    save(id, plan.parentId);
  }
  // A collapsed target would swallow what was just dropped into it.
  if (where === "inside" && model.view().find((row) => row.id === targetId)?.expanded === false)
    for (const row of model.toggle(targetId)) changed.add(row);
  show(changed);
  const name = (id: number) => model.get(id)?.title || "tab";
  const what = plan.roots.length === 1 ? name(plan.roots[0]) : `${plan.roots.length} tabs`;
  const under = plan.parentId === undefined ? "to the top level" : `under ${name(plan.parentId)}`;
  tell(`Moved ${what} ${under}.`, []);
  (async () => {
    for (const { id, index } of plan.moves) await browser.tabs.move(id, { index });
    if (!groups.size) return;
    // Asked from the browser: the model may not have caught up with the moves.
    const now = await Promise.all(plan.ids.map((id) => browser.tabs.get(id)));
    const joins = groups.has(plan.groupId);
    // Grouping a member again would move it to the end of its group.
    const wrong = now.filter((tab) =>
      joins ? tab.groupId !== plan.groupId : groups.has(tab.groupId ?? -1),
    );
    if (!wrong.length) return;
    const ids = wrong.map((tab) => tab.id as number);
    if (joins) await groupTabs(ids, { groupId: plan.groupId });
    else await browser.tabs.ungroup(ids);
    // Joining or leaving a group can move tabs, so the branch goes back to its place.
    for (const [at, id] of plan.ids.entries())
      await browser.tabs.move(id, { index: plan.start + at });
  })().catch((error) => reportError("tab-sidebar", "move tabs", error));
  return true;
}

/** The tabs a drag or a move key on this row takes along: the selection if the row is in it. */
const movingWith = (id: number) => (selection.has(id) ? selection.ordered(visibleIds()) : [id]);

// A filtered list hides the siblings a move would be relative to.
const cannotMove = () => {
  if (!isFiltering(filter)) return false;
  tell("Clear the filter to move tabs.", []);
  return true;
};

let dragged: number[] = [];
const DRAG_TYPE = "application/x-foxtra-tab";

const unmark = () => {
  for (const tab of list.querySelectorAll<HTMLElement>("[data-drop]")) delete tab.dataset.drop;
};

/** The row under the pointer and which part of it: top edge, bottom edge or the middle. */
function dropSpot(event: DragEvent) {
  const tab = (event.target as Element).closest<HTMLElement>(".tab");
  if (!tab || !dragged.length) return undefined;
  const { top, height } = tab.getBoundingClientRect();
  const y = (event.clientY - top) / height;
  const where: Where = y < 0.25 ? "before" : y > 0.75 ? "after" : "inside";
  const id = Number(tab.dataset.id);
  if (!planMove(model.view(), model.ids(), dragged, id, where)) return undefined;
  return { tab, id, where };
}

list.addEventListener("dragstart", (event) => {
  const tab = (event.target as Element).closest<HTMLElement>(".tab");
  if (!tab || !event.dataTransfer || Number(tab.dataset.id) < 0) return;
  if (cannotMove()) return event.preventDefault();
  dragged = movingWith(Number(tab.dataset.id));
  // An own type, so that a drop on a page or a text field does nothing.
  event.dataTransfer.setData(DRAG_TYPE, "");
  event.dataTransfer.effectAllowed = "move";
});

list.addEventListener("dragover", (event) => {
  unmark();
  const spot = dropSpot(event);
  if (!spot) return;
  event.preventDefault();
  spot.tab.dataset.drop = spot.where;
});

list.addEventListener("drop", (event) => {
  const spot = dropSpot(event);
  unmark();
  if (!spot) return;
  event.preventDefault();
  moveTabs(dragged, spot.id, spot.where);
});

list.addEventListener("dragend", () => {
  dragged = [];
  unmark();
});

// Tree keys: Up and Down move through the visible rows (with Shift they select), Right opens a
// branch or enters it, Left closes a branch or goes to its parent. Space selects, Enter activates,
// and Alt with an arrow moves the tab.
const TREE_KEYS = [" ", "Enter", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"];
list.addEventListener("keydown", (event) => {
  if (!TREE_KEYS.includes(event.key)) return;
  const button = (event.target as Element).closest<HTMLElement>(".tab");
  if (!button) return;
  const view = model.view().filter((row) => !row.hidden);
  const at = view.findIndex((row) => row.id === Number(button.dataset.id));
  const row = view[at];
  if (!row) return;
  event.preventDefault();
  if (event.altKey && event.key.startsWith("Arrow")) {
    if (row.id < 0) return;
    if (cannotMove()) return;
    const moving = movingWith(row.id);
    const to = keyTarget(model.view(), moving, row.id, event.key);
    if (to) moveTabs(moving, ...to);
    return;
  }
  if (event.key === "Enter") {
    const { shiftKey, ctrlKey, metaKey } = event;
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey, ctrlKey, metaKey }));
  } else if (event.key === " ") {
    if (row.id < 0) toggleGroup(row.id);
    else show(selection.toggle(row.id));
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    const next = view[event.key === "ArrowDown" ? at + 1 : at - 1];
    if (!next) return;
    if (event.shiftKey && next.id >= 0)
      show(selection.range(visibleIds(), next.id, selection.anchorOr(row.id)));
    focusRow(next.id);
  } else if (event.key === "ArrowRight") {
    if (!row.expandable) return;
    if (row.expanded) focusRow(view[at + 1]?.id);
    else flip(row.id);
  } else if (row.expandable && row.expanded) flip(row.id);
  else if (row.id >= 0)
    focusRow(
      row.parentId ?? (groups.has(row.groupId ?? -1) ? headerId(row.groupId as number) : undefined),
    );
});

// Each action runs once per selected tab, from top to bottom. A failure is reported, the others run.
pinSelected.addEventListener("click", () => {
  const pinned = !selection.list().every((id) => model.get(id)?.pinned);
  for (const id of selection.ordered(visibleIds())) {
    browser.tabs
      .update(id, { pinned })
      .catch((error) => reportError("tab-sidebar", "pin a tab", error));
  }
});

closeSelected.addEventListener("click", () => close(selection.ordered(visibleIds())));
closeAnyway.addEventListener("click", () => close(waiting, true));
clearSelection.addEventListener("click", () => show(selection.clear()));

initTabMenu(list, {
  isOn: () => enabledList.some((f) => f.id === sidebarContextMenu.id),
  // The menu of a selected row acts on the selection, of any other row on that tab alone.
  targets: (id) => (selection.has(id) ? selection.ordered(visibleIds()) : [id]),
  close,
});

action.addEventListener("click", () => onAction?.());

query.addEventListener("input", applyFilter);
query.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  event.preventDefault();
  clearFilter();
});
for (const toggle of [audibleToggle, pinnedToggle]) {
  toggle.addEventListener("click", () => {
    toggle.setAttribute("aria-pressed", String(toggle.getAttribute("aria-pressed") !== "true"));
    applyFilter();
  });
}
clearButton.addEventListener("click", clearFilter);

browser.storage.onChanged.addListener((changes, area) => {
  if (
    area === "local" &&
    Object.keys(changes).some((key) => isStateKey(key) || key === rowHeight.key)
  )
    refreshLater();
});
browser.permissions.onAdded.addListener(refreshLater);
browser.permissions.onRemoved.addListener(refreshLater);
refreshLater();
