import { reportError } from "../core/errors";
import type { Feature } from "../core/feature";
import type { PopupSection } from "../popup/actions";
import { plural, t } from "../shared/i18n";
import { searchItems } from "../shared/text-search";

const RESULT_LIMIT = 50;
const DEBOUNCE_MS = 60;
const INPUT_ID = "tab-search-input";
const LIST_ID = "tab-search-results";

type Tab = browser.tabs.Tab;

/** Tabs of normal windows only. Private windows are left out even if Firefox returns them. */
export async function normalTabs(): Promise<Tab[]> {
  const windows = await browser.windows.getAll({ windowTypes: ["normal"] });
  const normal = new Set(windows.filter((w) => !w.incognito).map((w) => w.id));
  return (await browser.tabs.query({})).filter((tab) => normal.has(tab.windowId));
}

/** Best matches of the query in title and URL, at most RESULT_LIMIT. Blank query: none. */
export function searchTabs(tabs: Tab[], query: string): Tab[] {
  if (!query.trim()) return [];
  return searchItems(tabs, query, (tab) => [tab.title, tab.url]).slice(0, RESULT_LIMIT);
}

/** Next result index for an arrow key, wrapping at both ends. */
export function nextIndex(current: number, delta: number, count: number): number {
  return count === 0 ? -1 : (((current + delta) % count) + count) % count;
}

/** Switches to the tab and focuses its window, in that order. */
export async function showTab(tab: Tab) {
  if (tab.id === undefined || tab.windowId === undefined) return;
  await browser.tabs.update(tab.id, { active: true });
  await browser.windows.update(tab.windowId, { focused: true });
}

function renderSearch(el: HTMLElement) {
  const doc = el.ownerDocument;
  const label = doc.createElement("label");
  label.htmlFor = INPUT_ID;
  label.textContent = t("tabSearchLabel");
  const input = doc.createElement("input");
  input.id = INPUT_ID;
  input.type = "search";
  input.dir = "auto";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("aria-controls", LIST_ID);
  input.autocomplete = "off";
  const list = doc.createElement("ul");
  list.id = LIST_ID;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", t("matchingTabs"));
  const status = doc.createElement("p");
  status.className = "status";
  status.setAttribute("role", "status");
  el.replaceChildren(label, input, list, status);

  let tabs: Tab[] = [];
  let granted = true;
  let results: Tab[] = [];
  let active = -1;
  let timer: number | undefined;
  // The list still belongs to an older query than the input holds.
  let stale = false;

  const highlight = (index: number) => {
    active = index;
    [...list.children].forEach((item, i) => {
      item.setAttribute("aria-selected", String(i === index));
    });
    if (index >= 0) input.setAttribute("aria-activedescendant", `${LIST_ID}-${index}`);
    else input.removeAttribute("aria-activedescendant");
  };

  const choose = (index: number) => {
    const tab = results[index];
    if (!tab) return;
    showTab(tab).catch(async (error) => {
      reportError("tab-search", "switch to a tab", error);
      // The tab may have closed since the list was read. If reading fails too, keep the old list.
      await normalTabs().then(
        (all) => {
          tabs = all;
          update();
        },
        () => {},
      );
      status.textContent = t("switchFailed");
    });
  };

  const update = () => {
    stale = false;
    results = granted ? searchTabs(tabs, input.value) : [];
    list.replaceChildren(
      ...results.map((tab, i) => {
        const item = doc.createElement("li");
        item.id = `${LIST_ID}-${i}`;
        item.setAttribute("role", "option");
        const title = doc.createElement("span");
        title.textContent = tab.title || tab.url || t("untitledTab");
        title.dir = "auto";
        const address = doc.createElement("span");
        address.className = "address";
        address.textContent = tab.url ?? "";
        address.dir = "ltr";
        item.append(title, address);
        item.addEventListener("click", () => choose(i));
        return item;
      }),
    );
    input.setAttribute("aria-expanded", String(results.length > 0));
    highlight(results.length ? 0 : -1);
    status.textContent = !granted
      ? t("tabSearchNeedsPermission")
      : input.value.trim()
        ? results.length
          ? plural("tabsFound", results.length, results.length)
          : t("noTabsMatch")
        : "";
  };

  input.addEventListener("input", () => {
    stale = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
      void loaded.then(update);
    }, DEBOUNCE_MS);
  });
  input.addEventListener("keydown", (event) => {
    // Enter, Escape and the arrows belong to the input method while it composes.
    if (event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      highlight(nextIndex(active, event.key === "ArrowDown" ? 1 : -1, results.length));
      list.children[active]?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (!stale) return choose(active);
      // Do not wait for the debounce: search for what is typed, then choose.
      clearTimeout(timer);
      void loaded.then(() => {
        if (stale) update();
        choose(active);
      });
    } else if (event.key === "Escape" && input.value) {
      event.preventDefault();
      input.value = "";
      update();
    }
  });

  status.textContent = t("loadingTabs");
  // Tabs are read once per popup open. Without the permission Firefox hides titles and URLs.
  const loaded = Promise.all([
    normalTabs(),
    browser.permissions.contains({ permissions: ["tabs"] }),
  ])
    .then(([all, allowed]) => {
      tabs = all;
      granted = allowed;
      status.textContent = granted ? "" : t("tabSearchNeedsPermission");
    })
    .catch((error) => {
      status.textContent = t("couldNotReadTabs");
      return reportError("tab-search", "read the tabs", error);
    });
}

const section: PopupSection = {
  get title() {
    return t("tabSearchName");
  },
  render: renderSearch,
};

export const tabSearch: Feature = {
  id: "tab-search",
  get name() {
    return t("tabSearchName");
  },
  get description() {
    return t("tabSearchDescription");
  },
  category: "tabs",
  permissions: ["tabs"],
  popup: { section },
  start() {},
  stop() {},
};
