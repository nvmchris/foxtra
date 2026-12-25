import type { Feature } from "../core/feature";

// Nothing runs in the background: the sidebar panel (src/sidebar/preview.ts) takes the pictures.
export const sidebarPreviews: Feature = {
  id: "sidebar-previews",
  name: "Tab previews in sidebar",
  description:
    "Shows a picture of a tab while the pointer or the keyboard is on it in the tab sidebar. The pictures are kept in memory only.",
  category: "sidebar",
  permissions: ["tabs"],
  // tabs.captureTab needs access to all sites.
  origins: ["<all_urls>"],
  start() {},
  stop() {},
};
