import { conflictMessage, inConflict } from "./conflicts";
import type { Feature } from "./feature";
import { setEnabled } from "./state";

export type EnableResult = { ok: true } | { ok: false; reason: string };

export interface Needs {
  permissions: browser._manifest.OptionalPermission[];
  origins: string[];
}

export const needsOf = (feature: Feature): Needs => ({
  permissions: feature.permissions ?? [],
  origins: feature.origins ?? [],
});

export const describeNeeds = ({ permissions, origins }: Needs) =>
  [
    ...permissions.map((p) => `the "${p}" permission`),
    ...origins.map((o) => `access to ${o}`),
  ].join(", ");

/**
 * `enabled` are the features that are on now (see `readStatus`); load them before the click.
 *
 * Asks for the feature's permissions and switches it on. Call it directly in a click
 * handler of an extension page, with no `await` before it, or Firefox refuses to ask.
 * Also the way to grant revoked permissions again.
 */
export async function enableFeature(feature: Feature, enabled: Feature[]): Promise<EnableResult> {
  const blockers = enabled.filter((other) => inConflict(feature, other));
  if (blockers.length) return { ok: false, reason: conflictMessage(feature, blockers) };
  const needs = needsOf(feature);
  if (needs.permissions.length || needs.origins.length) {
    const refused = `${feature.name} stays off. It needs ${describeNeeds(needs)}`;
    try {
      if (!(await browser.permissions.request(needs))) {
        return { ok: false, reason: `${refused}, which was not allowed.` };
      }
    } catch (error) {
      return { ok: false, reason: `${refused}, but Firefox could not ask: ${error}` };
    }
  }
  await setEnabled(feature.id, true);
  return { ok: true };
}
