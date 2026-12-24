import { setting } from "../core/settings";

/** Saved order and visibility of popup actions. Keys are `keyOf(featureId, actionId)`. */
export interface PopupLayout {
  order: string[];
  hidden: string[];
}

const isKeys = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((key) => typeof key === "string");

const isLayout = (value: unknown): value is PopupLayout =>
  typeof value === "object" &&
  value !== null &&
  isKeys((value as PopupLayout).order) &&
  isKeys((value as PopupLayout).hidden);

// The popup is not a feature, so the setting is declared here rather than in a feature file.
export const popupLayout = setting<PopupLayout>(
  "popup.layout",
  { order: [], hidden: [] },
  isLayout,
);

export const keyOf = (featureId: string, actionId: string) => `${featureId}/${actionId}`;

/** Items in the saved order. Keys that no longer exist are ignored; new items follow in their given order. */
export function ordered<T extends { key: string }>(items: T[], layout: PopupLayout): T[] {
  const rank = new Map(layout.order.map((key, i) => [key, i]));
  return items
    .map((item, index) => ({ item, index, rank: rank.get(item.key) ?? layout.order.length }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ item }) => item);
}

/** A row of the arrange editor: one action, in order, with its visibility. */
export interface Row {
  key: string;
  label: string;
  hidden: boolean;
}

/**
 * The layout to save after an edit. Keys of actions that are not in `rows` (for example from
 * features that are switched off) keep their old place, so switching a feature on again restores it.
 */
export function toLayout(rows: Row[], previous: PopupLayout): PopupLayout {
  const known = new Set(rows.map((row) => row.key));
  const kept = (keys: string[]) => keys.filter((key) => !known.has(key));
  return {
    order: [...rows.map((row) => row.key), ...kept(previous.order)],
    hidden: [...rows.filter((row) => row.hidden).map((row) => row.key), ...kept(previous.hidden)],
  };
}
