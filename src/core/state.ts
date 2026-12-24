import type { Feature } from "./feature";
import { type Needs, needsOf } from "./permissions";

/** One key per feature, so that two pages toggling at once cannot lose an update. */
const PREFIX = "enabled:";

export const setEnabled = (id: string, enabled: boolean) =>
  browser.storage.local.set({ [PREFIX + id]: enabled });

export const isStateKey = (key: string) => key.startsWith(PREFIX);

export interface FeatureStatus {
  id: string;
  /** Selected by the user. */
  enabled: boolean;
  /** Should be running. */
  active: boolean;
  /** Needed but not granted. Offer `enableFeature` again if the feature is enabled. */
  missing: Needs;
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

/** What the background runs and what options page and popup show, one entry per feature. */
export async function readStatus(features: Feature[]): Promise<FeatureStatus[]> {
  const stored = await browser.storage.local.get(features.map((f) => PREFIX + f.id));
  return Promise.all(
    features.map(async (feature) => {
      const needs = needsOf(feature);
      const missing = {
        permissions: await filterMissing(needs.permissions, (p) => ({ permissions: [p] })),
        origins: await filterMissing(needs.origins, (o) => ({ origins: [o] })),
      };
      const enabled = stored[PREFIX + feature.id] === true;
      const active = enabled && !missing.permissions.length && !missing.origins.length;
      return { id: feature.id, enabled, active, missing };
    }),
  );
}
