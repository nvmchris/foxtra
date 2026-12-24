import type { Feature } from "../core/feature";

// Nothing runs in the background: the sidebar panel (src/sidebar/tab-menu.ts) shows the menu
// while the feature is on. A page-drawn menu needs no menus permission, so nothing is required.
export const sidebarContextMenu: Feature = {
  id: "sidebar-context-menu",
  name: "Sidebar context menu",
  description:
    "Right-click or Shift+F10 on a tab in the sidebar opens its actions: close, pin, duplicate, move to new window, reload, mute.",
  category: "sidebar",
  permissions: ["tabs"],
  start() {},
  stop() {},
};
