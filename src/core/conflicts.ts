import type { Feature } from "./feature";

/** Conflicts count in both directions, even if only one feature declares them. */
export const inConflict = (a: Feature, b: Feature) =>
  Boolean(a.conflicts?.includes(b.id) || b.conflicts?.includes(a.id));

export const conflictMessage = (feature: Feature, others: Feature[]) =>
  `${feature.name} cannot be on together with ${others.map((o) => o.name).join(" and ")}. ` +
  `Switch ${others.map((o) => o.name).join(" and ")} off first.`;
