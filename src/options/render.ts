import { categories } from "../core/feature";
import { describeNeeds } from "../core/permissions";
import type { FeatureStatus } from "../core/state";
import { t } from "../shared/i18n";

export interface Group<T> {
  key: string;
  title: string;
  items: T[];
}

const isKnown = (category?: string): category is keyof typeof categories =>
  category !== undefined && Object.hasOwn(categories, category);

/** Groups in the order of `categories`. Empty groups are left out; unknown ones go last. */
export function groupByCategory<T extends { category?: string }>(items: T[]): Group<T>[] {
  const groups = new Map<string, Group<T>>();
  for (const item of items) {
    const key = isKnown(item.category) ? item.category : "other";
    let group = groups.get(key);
    if (!group) {
      const title = isKnown(item.category) ? categories[item.category] : t("categoryOther");
      group = { key, title, items: [] };
      groups.set(key, group);
    }
    group.items.push(item);
  }
  return [...Object.keys(categories), "other"].flatMap((key) => groups.get(key) ?? []);
}

/** Why a selected feature is not running, or undefined if it runs or is not selected. */
export function stopReason(status: FeatureStatus, safeMode: boolean): string | undefined {
  if (!status.enabled || status.active) return undefined;
  if (safeMode) return t("stoppedSafeMode");
  if (status.conflict) return status.conflict;
  const { permissions, origins } = status.missing;
  if (permissions.length || origins.length) {
    return t("stoppedNeeds", describeNeeds(status.missing));
  }
  return undefined;
}
