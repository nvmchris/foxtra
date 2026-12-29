import type { Feature } from "../core/feature";
import { t } from "../shared/i18n";

// Nothing runs in the background: the sidebar panel (src/sidebar/preview.ts) takes the pictures.
export const sidebarPreviews: Feature = {
  id: "sidebar-previews",
  get name() {
    return t("sidebarPreviewsName");
  },
  get description() {
    return t("sidebarPreviewsDescription");
  },
  category: "sidebar",
  permissions: ["tabs"],
  // tabs.captureTab needs access to all sites.
  origins: ["<all_urls>"],
  start() {},
  stop() {},
};
