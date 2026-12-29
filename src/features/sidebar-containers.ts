import type { Feature } from "../core/feature";

// Nothing runs in the background: the sidebar panel (src/sidebar/panel.ts) reads the
// containers while it shows tabs and this feature is on (see src/sidebar/containers.ts).
export const sidebarContainers: Feature = {
  id: "sidebar-containers",
  name: "Container names in sidebar",
  description: "Shows the container name and color of each tab in the tab sidebar.",
  category: "sidebar",
  start() {},
  stop() {},
};
