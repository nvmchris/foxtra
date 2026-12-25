import type { Feature } from "../core/feature";

// Nothing runs in the background: the sidebar panel (src/sidebar/panel.ts) reads the groups while
// it shows tabs and this feature is on (see src/sidebar/groups.ts).
export const sidebarTabGroups: Feature = {
  id: "sidebar-tab-groups",
  name: "Tab groups in sidebar",
  description: "Shows tab groups with their name and color in the tab sidebar.",
  category: "sidebar",
  permissions: ["tabGroups"],
  start() {},
  stop() {},
};
