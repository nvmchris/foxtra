import { t } from "../shared/i18n";
import type { Feature } from "./feature";

/** Conflicts count in both directions, even if only one feature declares them. */
export const inConflict = (a: Feature, b: Feature) =>
  Boolean(a.conflicts?.includes(b.id) || b.conflicts?.includes(a.id));

export const conflictMessage = (feature: Feature, others: Feature[]) => {
  const names = others.map((o) => o.name).reduce((list, name) => t("listAnd", list, name));
  return t("conflictMessage", feature.name, names);
};
