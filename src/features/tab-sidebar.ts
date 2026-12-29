import type { Feature } from "../core/feature";
import { t } from "../shared/i18n";

// Nothing runs in the background: the sidebar panel (src/sidebar/panel.ts) does the work
// while it is open and shows its off message while this feature is off.
export const tabSidebar: Feature = {
  id: "tab-sidebar",
  get name() {
    return t("tabSidebarName");
  },
  get description() {
    return t("tabSidebarDescription");
  },
  category: "sidebar",
  permissions: ["tabs", "sessions"],
  start() {},
  stop() {},
};
