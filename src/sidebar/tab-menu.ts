// The sidebar's menu for one tab row: a plain DOM menu, not menus.overrideContext (untested in a sidebar).
// Tests live in test/sidebar-tab-menu.test.ts.
import { reportError } from "../core/errors";
import { isRtl } from "../shared/direction";
import { type PluralKey, plural, t } from "../shared/i18n";

export const tabActions = ["close", "pin", "duplicate", "new-window", "reload", "mute"] as const;
export type TabAction = (typeof tabActions)[number];

/** Menu labels, read when the menu opens. The state shown is the one of the tab it opened on. */
export function menuItems(tab: browser.tabs.Tab, count = 1): [TabAction, string][] {
  const label = (key: PluralKey) => plural(key, count, count);
  return [
    ["close", label("menuClose")],
    ["pin", label(tab.pinned ? "menuUnpin" : "menuPin")],
    ["duplicate", label("menuDuplicate")],
    ["new-window", label("menuNewWindow")],
    ["reload", label("menuReload")],
    ["mute", label(tab.mutedInfo?.muted ? "menuUnmute" : "menuMute")],
  ];
}

/**
 * Runs one action on the tabs, in order. Pin and mute give every tab the opposite of what `lead`,
 * the tab the menu opened on, has now. Closing is not here: it goes through close.ts.
 */
export async function runAction(
  action: Exclude<TabAction, "close">,
  tabIds: readonly number[],
  lead: number,
  api: typeof browser = browser,
): Promise<void> {
  if (action === "new-window") {
    const [first, ...rest] = tabIds;
    const window = await api.windows.create({ tabId: first });
    if (rest.length) await api.tabs.move(rest, { windowId: window.id as number, index: -1 });
    return;
  }
  const state = action === "pin" || action === "mute" ? await api.tabs.get(lead) : undefined;
  for (const id of tabIds) {
    if (action === "pin") await api.tabs.update(id, { pinned: !state?.pinned });
    else if (action === "mute") await api.tabs.update(id, { muted: !state?.mutedInfo?.muted });
    else if (action === "duplicate") await api.tabs.duplicate(id);
    else await api.tabs.reload(id);
  }
}

/** What the panel gives the menu: the tabs it acts on, and the guarded close. */
export interface MenuHost {
  isOn: () => boolean;
  targets: (tabId: number) => number[];
  close: (tabIds: number[]) => void;
}

let open: { menu: HTMLUListElement; row: HTMLElement } | undefined;
let seq = 0;

/** Closes the menu; focus goes back to the row unless the user moved focus elsewhere. */
export function closeMenu(focusRow = true) {
  if (!open) return;
  const { menu, row } = open;
  open = undefined;
  menu.remove();
  if (focusRow && row.isConnected) row.focus();
}

async function openMenu(row: HTMLElement, host: MenuHost) {
  closeMenu(false);
  const current = ++seq;
  const tab = await browser.tabs.get(Number(row.dataset.id)).catch(() => undefined);
  if (!tab || current !== seq || !row.isConnected) return;
  // Read once, so the menu does what its labels say.
  const lead = Number(row.dataset.id);
  const targets = host.targets(lead);

  const menu = document.createElement("ul");
  menu.className = "tab-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", t("tabActionsMenu"));
  for (const [action, label] of menuItems(tab, targets.length)) {
    const item = document.createElement("li");
    item.setAttribute("role", "none"); // The list markup would split the menu from its items.
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "menuitem");
    button.tabIndex = -1;
    button.textContent = label;
    button.addEventListener("click", () => {
      closeMenu();
      if (action === "close") return host.close(targets);
      runAction(action, targets, lead).catch((error) =>
        reportError("sidebar-context-menu", "run a tab action", error),
      );
    });
    item.append(button);
    menu.append(item);
  }

  menu.addEventListener("keydown", (event) => {
    const items = [...menu.querySelectorAll<HTMLButtonElement>("button")];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const last = items.length - 1;
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      closeMenu();
    } else if (event.key === "ArrowDown") items[at >= last ? 0 : at + 1]?.focus();
    else if (event.key === "ArrowUp") items[at <= 0 ? last : at - 1]?.focus();
    else if (event.key === "Home") items[0]?.focus();
    else if (event.key === "End") items[last]?.focus();
    else return;
    event.preventDefault();
  });
  // Focus that leaves the menu (a click elsewhere) closes it without taking focus back.
  menu.addEventListener("focusout", (event) => {
    if (open?.menu === menu && !menu.contains(event.relatedTarget as Node | null)) closeMenu(false);
  });

  document.body.append(menu);
  const { left, right, bottom } = row.getBoundingClientRect();
  // Just inside the row's starting edge.
  const x = isRtl() ? right - 8 - menu.offsetWidth : left + 8;
  menu.style.left = `${Math.max(0, Math.min(x, innerWidth - menu.offsetWidth))}px`;
  menu.style.top = `${Math.max(0, Math.min(bottom, innerHeight - menu.offsetHeight))}px`;
  open = { menu, row };
  (menu.querySelector("button") as HTMLButtonElement).focus();
}

/** Opens the menu on right click and on the keyboard menu keys (Menu, Shift+F10) for a row of `list`. */
export function initTabMenu(list: HTMLElement, host: MenuHost) {
  list.addEventListener("contextmenu", (event) => {
    const row = (event.target as Element).closest<HTMLElement>(".tab");
    if (!row || !host.isOn() || Number(row.dataset.id) < 0) return;
    event.preventDefault();
    openMenu(row, host);
  });
  list.addEventListener("keydown", (event) => {
    const menuKey = event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");
    if (!menuKey || !host.isOn()) return;
    const row = (event.target as Element).closest<HTMLElement>(".tab");
    if (!row || Number(row.dataset.id) < 0) return;
    event.preventDefault();
    openMenu(row, host);
  });
}
