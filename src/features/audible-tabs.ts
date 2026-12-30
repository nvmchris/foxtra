import { reportError } from "../core/errors";
import type { Feature } from "../core/feature";
import { t } from "../shared/i18n";

interface Row {
  id: number;
  windowId: number;
  title: string;
  muted: boolean;
  item: HTMLLIElement;
  name: HTMLSpanElement;
  state: HTMLSpanElement;
  mute: HTMLButtonElement;
  jump: HTMLButtonElement;
}

const titleOf = (tab: browser.tabs.Tab) => tab.title || t("untitledTab");

function paint(row: Row) {
  const verb = t(row.muted ? "unmute" : "mute");
  row.name.textContent = row.title;
  row.name.dir = "auto";
  row.state.textContent = row.muted ? t("muted") : "";
  row.mute.textContent = verb;
  row.mute.setAttribute("aria-label", t("labelFor", verb, row.title));
  row.jump.setAttribute("aria-label", t("jumpTo", row.title));
}

/** Shows the tabs that play sound, updated while the popup is open. Private tabs are left out. */
function render(el: HTMLElement) {
  const doc = el.ownerDocument;
  const note = doc.createElement("p");
  note.className = "status";
  note.setAttribute("role", "status");
  const list = doc.createElement("ul");
  list.setAttribute("aria-label", t("audibleList"));
  el.append(note, list);

  const rows = new Map<number, Row>();
  const refreshNote = () => {
    note.textContent = rows.size ? "" : t("noAudibleTabs");
  };

  const attempt = async (label: string, action: () => Promise<void>) => {
    try {
      await action();
    } catch (error) {
      note.textContent = t("tabNotChanged");
      await reportError("audible-tabs", label, error);
    }
  };

  const add = (tab: browser.tabs.Tab & { id: number }) => {
    const item = doc.createElement("li");
    const name = doc.createElement("span");
    const state = doc.createElement("span");
    const mute = doc.createElement("button");
    mute.type = "button";
    const jump = doc.createElement("button");
    jump.type = "button";
    jump.textContent = t("jump");
    const row: Row = {
      id: tab.id,
      windowId: tab.windowId ?? -1,
      title: titleOf(tab),
      muted: tab.mutedInfo?.muted === true,
      item,
      name,
      state,
      mute,
      jump,
    };
    mute.addEventListener("click", () => {
      attempt("mute a tab", async () => {
        // Flip before waiting, so a second click toggles back.
        const next = !row.muted;
        row.muted = next;
        paint(row);
        try {
          await browser.tabs.update(row.id, { muted: next });
        } catch (error) {
          row.muted = !next;
          paint(row);
          throw error;
        }
      });
    });
    jump.addEventListener("click", () =>
      attempt("jump to a tab", async () => {
        await browser.tabs.update(row.id, { active: true });
        await browser.windows.update(row.windowId, { focused: true });
      }),
    );
    item.append(name, state, mute, jump);
    paint(row);
    rows.set(tab.id, row);
    list.append(item);
    refreshNote();
  };

  const remove = (id: number) => {
    const row = rows.get(id);
    if (!row) return;
    const focused = doc.activeElement;
    const all = [...rows.values()];
    const at = all.indexOf(row);
    const neighbour = all[at + 1] ?? all[at - 1];
    rows.delete(id);
    row.item.remove();
    refreshNote();
    // Keep the keyboard user in the section when their row goes away.
    if (focused !== row.mute && focused !== row.jump) return;
    if (neighbour)
      (focused === row.jump ? neighbour.jump : neighbour.mute).focus();
    else {
      note.tabIndex = -1;
      note.focus();
    }
  };

  // Listed means audible, which Firefox keeps true for a muted tab that is still playing.
  const sync = (tab: browser.tabs.Tab) => {
    const { id } = tab;
    if (id === undefined) return;
    if ((!tab.audible && !tab.mutedInfo?.muted) || tab.incognito)
      return remove(id);
    const row = rows.get(id);
    if (!row) return add({ ...tab, id });
    row.title = titleOf(tab);
    row.muted = tab.mutedInfo?.muted === true;
    paint(row);
  };

  // Tabs that changed or closed while the first load waited: its snapshot of them is outdated.
  const touched = new Set<number>();
  const onUpdated = (
    tabId: number,
    _change: unknown,
    tab: browser.tabs.Tab,
  ) => {
    touched.add(tabId);
    sync(tab);
  };
  const onRemoved = (tabId: number) => {
    touched.add(tabId);
    remove(tabId);
  };

  browser.tabs.onUpdated.addListener(onUpdated);
  browser.tabs.onRemoved.addListener(onRemoved);
  const close = () => {
    browser.tabs.onUpdated.removeListener(onUpdated);
    browser.tabs.onRemoved.removeListener(onRemoved);
  };
  el.ownerDocument.defaultView?.addEventListener("pagehide", close, {
    once: true,
  });

  const load = async () => {
    try {
      const audibleTabs = await browser.tabs.query({ audible: true });
      const mutedTabs = await browser.tabs.query({ muted: true });

      const tabs = [
        ...new Map(
          [...audibleTabs, ...mutedTabs].map((tab) => [tab.id, tab]),
        ).values(),
      ];
      for (const tab of tabs) if (!touched.has(tab.id ?? -1)) sync(tab);
      refreshNote();
    } catch (error) {
      note.textContent = t("couldNotReadTabs");
      await reportError("audible-tabs", "read the tabs", error);
    }
  };
  load();
}

export const audibleTabs: Feature = {
  id: "audible-tabs",
  get name() {
    return t("audibleTabsName");
  },
  get description() {
    return t("audibleTabsDescription");
  },
  category: "tabs",
  permissions: ["tabs"],
  popup: {
    section: {
      get title() {
        return t("audibleTitle");
      },
      render,
    },
  },
  start() {},
  stop() {},
};
