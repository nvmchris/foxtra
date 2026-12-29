import type { Feature } from "../core/feature";
import { t } from "../shared/i18n";

// Nothing runs in the background: the sidebar panel (src/sidebar/tab-menu.ts) shows the menu
// while the feature is on. A page-drawn menu needs no menus permission, so nothing is required.
export const sidebarContextMenu: Feature = {
  id: "sidebar-context-menu",
  get name() {
    return t("sidebarContextMenuName");
  },
  get description() {
    return t("sidebarContextMenuDescription");
  },
  category: "sidebar",
  permissions: ["tabs"],
  start() {},
  stop() {},
};
