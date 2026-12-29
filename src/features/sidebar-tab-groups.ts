import type { Feature } from "../core/feature";
import { t } from "../shared/i18n";

// Nothing runs in the background: the sidebar panel (src/sidebar/panel.ts) reads the groups while
// it shows tabs and this feature is on (see src/sidebar/groups.ts).
export const sidebarTabGroups: Feature = {
  id: "sidebar-tab-groups",
  get name() {
    return t("sidebarTabGroupsName");
  },
  get description() {
    return t("sidebarTabGroupsDescription");
  },
  category: "sidebar",
  permissions: ["tabGroups"],
  start() {},
  stop() {},
};
