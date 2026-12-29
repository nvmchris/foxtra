import { plural, t } from "../shared/i18n";
import { formatList } from "../shared/locale";
import { conflictMessage, inConflict } from "./conflicts";
import { reportError } from "./errors";
import type { Feature } from "./feature";
import { readStatus, setEnabled } from "./state";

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
  formatList([
    ...permissions.map((p) => t("needsPermission", p)),
    ...origins.map((o) => t("needsAccess", o)),
  ]);

export const needsOfAll = (features: Feature[]): Needs => ({
  permissions: [...new Set(features.flatMap((f) => needsOf(f).permissions))],
  origins: [...new Set(features.flatMap((f) => needsOf(f).origins))],
});

/** What a click asked to switch on, for the background to finish if the page is closed. */
const PENDING = "core.pendingEnable";
/** A refusal can go unnoticed: a later grant must not switch these on. */
const PENDING_MS = 2 * 60_000;

async function setAllEnabled(features: Feature[]) {
  for (const feature of features) await setEnabled(feature.id, true);
}

/**
 * `enabled` are the features that are on now (see `readStatus`); load them before the click.
 *
 * Asks once for the permissions of all `features` and switches them on. Call it directly in a
 * click handler of an extension page, with no `await` before it, or Firefox refuses to ask.
 */
export async function enableFeatures(
  features: Feature[],
  enabled: Feature[],
): Promise<EnableResult> {
  const on = [...enabled];
  for (const feature of features) {
    const blockers = on.filter((other) => other.id !== feature.id && inConflict(feature, other));
    if (blockers.length) return { ok: false, reason: conflictMessage(feature, blockers) };
    on.push(feature);
  }
  const needs = needsOfAll(features);
  if (!needs.permissions.length && !needs.origins.length) {
    await setAllEnabled(features);
    return { ok: true };
  }
  const names = formatList(features.map((f) => f.name));
  // Not awaited: an await here would lose the click. Without it the request still works
  // while the page stays open.
  const stored = browser.storage.session
    .set({ [PENDING]: { ids: features.map((f) => f.id), until: Date.now() + PENDING_MS } })
    .catch((error) => reportError("core", "remember what to switch on", error));
  const clearPending = async () => {
    await stored;
    await browser.storage.session
      .remove(PENDING)
      .catch((error) => reportError("core", "forget what to switch on", error));
  };
  try {
    if (!(await browser.permissions.request(needs))) {
      await clearPending();
      const { length } = features;
      return { ok: false, reason: plural("enableRefused", length, names, describeNeeds(needs)) };
    }
  } catch (error) {
    await clearPending();
    const values = [names, describeNeeds(needs), String(error)];
    return { ok: false, reason: plural("enableCouldNotAsk", features.length, ...values) };
  }
  // Cleared last: until everything is on, the background can still finish.
  await setAllEnabled(features);
  await clearPending();
  return { ok: true };
}

/** `enableFeatures` for one. Also the way to grant revoked permissions again. */
export const enableFeature = (feature: Feature, enabled: Feature[]) =>
  enableFeatures([feature], enabled);

/** For the background, on `permissions.onAdded`: the page that asked may be gone. */
export async function finishPending(features: Feature[]) {
  const pending = (await browser.storage.session.get(PENDING))[PENDING] as
    | { ids: string[]; until: number }
    | undefined;
  if (!pending || Date.now() > pending.until) return;
  const statuses = await readStatus(features);
  const wanted = features.filter((f) => pending.ids.includes(f.id));
  const granted = statuses
    .filter((s) => pending.ids.includes(s.id))
    .every((s) => !s.missing.permissions.length && !s.missing.origins.length);
  if (!granted) return; // Another grant; the one asked for may still come.
  const on = features.filter((f) => statuses.some((s) => s.id === f.id && s.enabled));
  const free = wanted.filter((f) => !on.some((o) => o.id !== f.id && inConflict(f, o)));
  await setAllEnabled(free);
  await browser.storage.session.remove(PENDING);
}
