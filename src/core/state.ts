import { conflictMessage, inConflict } from "./conflicts";
import type { Feature } from "./feature";
import { readManaged } from "./managed";
import { type Needs, needsOf } from "./permissions";

/** One key per feature, so that two pages toggling at once cannot lose an update. */
const PREFIX = "enabled:";

export const setEnabled = (id: string, enabled: boolean) =>
  browser.storage.local.set({ [PREFIX + id]: enabled });

const SAFE_MODE = "core.safeMode";

/** While on, no feature runs. The selection is not touched, so switching it off restores it. */
export const setSafeMode = (on: boolean) => browser.storage.local.set({ [SAFE_MODE]: on });

export const readSafeMode = async () =>
  (await browser.storage.local.get(SAFE_MODE))[SAFE_MODE] === true;

export const isStateKey = (key: string) => key.startsWith(PREFIX) || key === SAFE_MODE;

export interface FeatureStatus {
  id: string;
  /** Selected by the user. */
  enabled: boolean;
  /** `enabled` is set by the organization and cannot be changed. */
  locked?: boolean;
  /** Should be running. */
  active: boolean;
  /** Needed but not granted. Offer `enableFeature` again if the feature is enabled. */
  missing: Needs;
  /** Set if an earlier, running feature keeps this one off. Show it to the user. */
  conflict?: string;
}

async function filterMissing<T>(names: T[], request: (name: T) => browser.permissions.Permissions) {
  // Firefox throws for an invalid origin: that must not take the other features down.
  const granted = await Promise.all(
    names.map(async (n) => {
      try {
        return await browser.permissions.contains(request(n));
      } catch (error) {
        console.error(`Could not check the permission ${n}`, error);
        return false;
      }
    }),
  );
  return names.filter((_, i) => !granted[i]);
}

async function missingOf(feature: Feature): Promise<Needs> {
  const { permissions, origins } = needsOf(feature);
  return {
    permissions: await filterMissing(permissions, (p) => ({ permissions: [p] })),
    origins: await filterMissing(origins, (o) => ({ origins: [o] })),
  };
}

/** What the background runs and what options page and popup show, one entry per feature. */
export async function readStatus(features: Feature[]): Promise<FeatureStatus[]> {
  const keys = features.map((f) => PREFIX + f.id);
  const stored = await browser.storage.local.get(keys);
  const managed = await readManaged(keys);
  const safeMode = await readSafeMode();
  const missing = await Promise.all(features.map(missingOf));
  const active: Feature[] = [];
  // In registry order: should two conflicting ones be stored as on, the first runs.
  return features.map((feature, i) => {
    const locked = typeof managed[PREFIX + feature.id] === "boolean";
    const enabled = (locked ? managed : stored)[PREFIX + feature.id] === true;
    const granted = !missing[i].permissions.length && !missing[i].origins.length;
    const blockers = enabled ? active.filter((other) => inConflict(feature, other)) : [];
    const run = !safeMode && enabled && granted && !blockers.length;
    if (run) active.push(feature);
    return {
      id: feature.id,
      enabled,
      ...(locked && { locked }),
      active: run,
      missing: missing[i],
      conflict: blockers.length ? conflictMessage(feature, blockers) : undefined,
    };
  });
}
