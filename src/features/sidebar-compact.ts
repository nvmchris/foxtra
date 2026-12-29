import type { Feature } from "../core/feature";
import { setting } from "../core/settings";
import { t } from "../shared/i18n";

export const DEFAULT_ROW_HEIGHT = 24;
/** WCAG 2.2 target size (2.5.8): a row must stay at least 24 by 24 CSS px to click. */
export const MIN_ROW_HEIGHT = 24;
export const MAX_ROW_HEIGHT = 48;

/** Clamps to 24 to 48 px and rounds; anything that is not a number gets the default. */
export const clampRowHeight = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.round(Math.min(Math.max(value, MIN_ROW_HEIGHT), MAX_ROW_HEIGHT))
    : DEFAULT_ROW_HEIGHT;

// Stored as given; the sidebar clamps it when it applies the value.
export const rowHeight = setting<number>(
  "sidebar-compact.rowHeight",
  DEFAULT_ROW_HEIGHT,
  (value) => typeof value === "number" && Number.isFinite(value),
);

// The sidebar page (src/sidebar/panel.ts) applies the mode while it is open.
export const sidebarCompact: Feature = {
  id: "sidebar-compact",
  get name() {
    return t("sidebarCompactName");
  },
  get description() {
    return t("sidebarCompactDescription");
  },
  category: "sidebar",
  settings: [
    {
      setting: rowHeight,
      control: {
        type: "number",
        get label() {
          return t("sidebarCompactRowHeight");
        },
        min: MIN_ROW_HEIGHT,
      },
    },
  ],
  start() {},
  stop() {},
};
