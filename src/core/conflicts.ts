import { t } from "../shared/i18n";
import { formatList } from "../shared/locale";
import type { Feature } from "./feature";

/** Conflicts count in both directions, even if only one feature declares them. */
export const inConflict = (a: Feature, b: Feature) =>
  Boolean(a.conflicts?.includes(b.id) || b.conflicts?.includes(a.id));

export const conflictMessage = (feature: Feature, others: Feature[]) => {
  const names = formatList(others.map((o) => o.name));
  return t("conflictMessage", feature.name, names);
};
