import { reportError } from "../core/errors";
import { type Feature, on } from "../core/feature";
import { features } from "../core/features";
import { enableFeature } from "../core/permissions";
import { isStateKey, readStatus } from "../core/state";
import { tabSidebar } from "../features/tab-sidebar";
import { parentsFromOpeners } from "../shared/tab-tree";
import {
  announcer,
  coalesce,
  differences,
  handle,
  isFiltering,
  type TabEvent,
  type TabFilter,
  type TabInfo,
  TabListModel,
  type ViewRow,
} from "./model";

// The only file that touches the DOM. The rules live in model.ts.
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

const windowId = (await browser.windows.getCurrent()).id ?? -1;
const model = new TabListModel();
const rows = new Map<number, HTMLDivElement>();
// The one button that is in the Tab order (roving tabindex), so 1000 rows are one tab stop.
let stop: HTMLButtonElement | undefined;
// The view the DOM shows.
let painted: ViewRow[] = [];
let enabledList: Feature[] = [];
let onAction: (() => void) | undefined;
let removers: ((() => void) | undefined)[] | undefined;
let chain: Promise<unknown> = Promise.resolve();
let refreshes: Promise<unknown> = Promise.resolve();
let filter: TabFilter = { text: "", audible: false, pinned: false };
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
});

/** Tab data changes run one after another, so an event never overtakes the first load. */
const queue = (job: () => unknown) => {
  chain = chain
    .then(job)
    .catch((error) => reportError("tab-sidebar", "update the tab list", error));
};

const paint = (row: ViewRow, item: HTMLDivElement) => {
  const button = item.firstElementChild as HTMLButtonElement;
  const toggle = button.nextElementSibling as HTMLElement;
  const label = row.title || row.url || "Untitled";
  if (button.textContent !== label) button.textContent = label;
  if (row.active) button.setAttribute("aria-current", "true");
  else button.removeAttribute("aria-current");
  button.setAttribute("aria-level", String(row.depth + 1));
  if (row.expandable) button.setAttribute("aria-expanded", String(row.expanded));
  else button.removeAttribute("aria-expanded");
  const sign = row.expandable ? (row.expanded ? "▾" : "▸") : "";
  if (toggle.textContent !== sign) toggle.textContent = sign;
  item.style.setProperty("--depth", String(row.depth));
  // A hidden row cannot hold the focus, so it goes to the filter field.
  if (row.hidden && isFiltering(filter) && item.contains(document.activeElement)) query.focus();
  item.hidden = row.hidden;
};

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

function setStop(button: HTMLButtonElement | undefined) {
  if (stop && stop !== button) stop.tabIndex = -1;
  stop = button;
  if (button) button.tabIndex = 0;
}

function ensureStop(view: ViewRow[] = model.view()) {
  if (stop?.isConnected && !stop.parentElement?.hidden) return;
  const visible = view.filter((row) => !row.hidden);
  const id = (visible.find((row) => row.active) ?? visible[0])?.id;
  setStop(id === undefined ? undefined : (rows.get(id)?.firstElementChild as HTMLButtonElement));
}

const focusRow = (id: number | undefined) => {
  const button = id === undefined ? undefined : rows.get(id)?.firstElementChild;
  if (!(button instanceof HTMLButtonElement)) return;
  setStop(button);
  button.focus();
};

/** Redraws only the rows the model reports as changed. */
function show(ids: Set<number>) {
  const view = model.view();
  const byId = new Map(view.map((row) => [row.id, row]));
  for (const id of differences(painted, view)) ids.add(id);
  painted = view;
  for (const id of ids) {
    const row = byId.get(id);
    const item = rows.get(id);
    if (!row) {
      if (item) {
        const button = item.firstElementChild as HTMLButtonElement;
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
  if (filter.text.trim() && ids.size) searchLater();
  if (isFiltering(filter)) announce(view);
}

function announce(view = model.view()) {
  const shown = view.filter((row) => !row.hidden).length;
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
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tab";
  button.setAttribute("role", "treeitem");
  button.dataset.id = String(id);
  button.tabIndex = -1;
  const toggle = document.createElement("span");
  toggle.className = "toggle";
  toggle.setAttribute("aria-hidden", "true");
  item.append(button, toggle);
  rows.set(id, item);
  return item;
}

/** Collapses or expands a branch. If focus was in a row that is now hidden, it goes to the branch. */
function flip(id: number) {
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
    { windowId, properties: ["title", "url", "audible", "pinned"] },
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

list.addEventListener("click", (event) => {
  const target = event.target as Element;
  const button = target.closest<HTMLButtonElement>("button.tab");
  if (button) {
    browser.tabs
      .update(Number(button.dataset.id), { active: true })
      .catch((error) => reportError("tab-sidebar", "activate a tab", error));
    return;
  }
  const toggle = target.closest("span.toggle");
  if (toggle) flip(Number((toggle.previousElementSibling as HTMLElement).dataset.id));
});

list.addEventListener("focusin", (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button.tab");
  if (button) setStop(button);
});

// Tree keys: Up and Down move through the visible rows, Right opens a branch or enters it,
// Left closes a branch or goes to its parent.
const TREE_KEYS = ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"];
list.addEventListener("keydown", (event) => {
  if (!TREE_KEYS.includes(event.key)) return;
  const button = (event.target as Element).closest<HTMLButtonElement>("button.tab");
  if (!button) return;
  const view = model.view().filter((row) => !row.hidden);
  const at = view.findIndex((row) => row.id === Number(button.dataset.id));
  const row = view[at];
  if (!row) return;
  event.preventDefault();
  if (event.key === "ArrowDown") focusRow(view[at + 1]?.id);
  else if (event.key === "ArrowUp") focusRow(view[at - 1]?.id);
  else if (event.key === "ArrowRight") {
    if (!row.expandable) return;
    if (row.expanded) focusRow(view[at + 1]?.id);
    else flip(row.id);
  } else if (row.expandable && row.expanded) flip(row.id);
  else focusRow(row.parentId);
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
  if (area === "local" && Object.keys(changes).some(isStateKey)) refreshLater();
});
browser.permissions.onAdded.addListener(refreshLater);
browser.permissions.onRemoved.addListener(refreshLater);
refreshLater();
