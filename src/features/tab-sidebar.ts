import type { Feature } from "../core/feature";

// Nothing runs in the background: the sidebar panel (src/sidebar/panel.ts) does the work
// while it is open and shows its off message while this feature is off.
export const tabSidebar: Feature = {
  id: "tab-sidebar",
  name: "Tab sidebar",
  description:
    "Shows the tabs of this window in the sidebar, pinned tabs first. Move tabs by dragging them, or with Alt and an arrow key.",
  category: "sidebar",
  permissions: ["tabs", "sessions"],
  start() {},
  stop() {},
};
