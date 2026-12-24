import { reportError } from "../core/errors";
import { type Feature, on } from "../core/feature";
import { features } from "../core/features";
import { enableFeature } from "../core/permissions";
import { isStateKey, readStatus } from "../core/state";
import { tabSidebar } from "../features/tab-sidebar";
import { handle, type TabEvent, type TabInfo, TabListModel, type TabRow } from "./model";

// The only file that touches the DOM. The rules live in model.ts.
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const list = $<HTMLElement>("list");
const pinnedList = $<HTMLUListElement>("pinned");
const tabList = $<HTMLUListElement>("tabs");
const message = $<HTMLParagraphElement>("message");
const action = $<HTMLButtonElement>("action");

const windowId = (await browser.windows.getCurrent()).id ?? -1;
const model = new TabListModel();
const rows = new Map<number, HTMLLIElement>();
// The one button that is in the Tab order (roving tabindex), so 1000 rows are one tab stop.
let stop: HTMLButtonElement | undefined;
let enabledList: Feature[] = [];
let onAction: (() => void) | undefined;
let removers: ((() => void) | undefined)[] | undefined;
let chain: Promise<unknown> = Promise.resolve();
let refreshes: Promise<unknown> = Promise.resolve();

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

const paint = (row: TabRow, button: HTMLButtonElement) => {
  const label = row.title || row.url || "Untitled";
  if (button.textContent !== label) button.textContent = label;
  if (row.active) button.setAttribute("aria-current", "true");
  else button.removeAttribute("aria-current");
};

/** Puts the row before the row that follows it in the strip, in its own list. */
const place = (id: number, item: HTMLLIElement, row: TabRow) => {
  const parent = row.pinned ? pinnedList : tabList;
  const next = rows.get(model.nextOf(id) ?? -1);
  const before = next?.parentElement === parent ? next : null;
  if (item.parentElement !== parent || item.nextElementSibling !== before) {
    // Moving a row drops its focus.
    const focused = item.contains(document.activeElement) ? document.activeElement : null;
    parent.insertBefore(item, before);
    (focused as HTMLElement | null)?.focus();
  }
};

function setStop(button: HTMLButtonElement | undefined) {
  if (stop && stop !== button) stop.tabIndex = -1;
  stop = button;
  if (button) button.tabIndex = 0;
}

function ensureStop() {
  if (stop?.isConnected) return;
  const id = model.ids().find((tabId) => model.get(tabId)?.active) ?? model.ids()[0];
  setStop(id === undefined ? undefined : (rows.get(id)?.firstElementChild as HTMLButtonElement));
}

/** Redraws only the rows the model reports as changed. */
function show(ids: Set<number>) {
  for (const id of ids) {
    const row = model.get(id);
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
    const next = item ?? createRow(id);
    paint(row, next.firstElementChild as HTMLButtonElement);
    place(id, next, row);
  }
  if (!stop?.isConnected) ensureStop();
}

function createRow(id: number): HTMLLIElement {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tab";
  button.dataset.id = String(id);
  button.tabIndex = -1;
  item.append(button);
  rows.set(id, item);
  return item;
}

function clear() {
  model.load([]);
  rows.clear();
  pinnedList.replaceChildren();
  tabList.replaceChildren();
  setStop(undefined);
}

async function load() {
  const tabs = await browser.tabs.query({ windowId });
  show(model.load(tabs.map(toInfo)));
}

const send = (event: TabEvent) => queue(() => show(handle(model, windowId, event)));

// Listeners are added only while the feature is on (see start and stopTabs).
const listeners = [
  on(
    () => browser.tabs.onCreated,
    (tab: browser.tabs.Tab) =>
      send({ type: "created", windowId: tab.windowId ?? -1, tab: toInfo(tab) }),
  ),
  on(
    () => browser.tabs.onRemoved,
    (tabId: number, info: { windowId: number }) =>
      send({ type: "removed", windowId: info.windowId, tabId }),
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
        if (tab)
          show(
            handle(model, windowId, {
              type: "created",
              windowId: info.newWindowId,
              tab: toInfo(tab),
            }),
          );
      }),
  ),
  on(
    () => browser.tabs.onDetached,
    (tabId: number, info: { oldWindowId: number }) =>
      send({ type: "removed", windowId: info.oldWindowId, tabId }),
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
    { windowId, properties: ["title", "audible", "pinned"] },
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
  const button = (event.target as Element).closest<HTMLButtonElement>("button.tab");
  if (!button) return;
  browser.tabs
    .update(Number(button.dataset.id), { active: true })
    .catch((error) => reportError("tab-sidebar", "activate a tab", error));
});

list.addEventListener("focusin", (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button.tab");
  if (button) setStop(button);
});

list.addEventListener("keydown", (event) => {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const button = (event.target as Element).closest<HTMLButtonElement>("button.tab");
  if (!button) return;
  const ids = model.ids();
  const at = ids.indexOf(Number(button.dataset.id));
  const next = ids[event.key === "ArrowDown" ? at + 1 : at - 1];
  if (at < 0 || next === undefined) return;
  event.preventDefault();
  (rows.get(next)?.firstElementChild as HTMLButtonElement | undefined)?.focus();
});

action.addEventListener("click", () => onAction?.());

browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && Object.keys(changes).some(isStateKey)) refreshLater();
});
browser.permissions.onAdded.addListener(refreshLater);
browser.permissions.onRemoved.addListener(refreshLater);
refreshLater();
