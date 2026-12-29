import { t } from "../shared/i18n";
import type { Feature } from "./feature";
import { migrations } from "./migrations";
import { readValues, replaceSettings, type Snapshot, writeSettings } from "./snapshot";

export interface Profile extends Snapshot {
  id: string;
  name: string;
}

export interface Profiles {
  /** The profile in use. Its settings are the live ones; its stored copy is old. */
  active?: string;
  list: Profile[];
}

const KEY = "core.profiles";

export async function readProfiles(): Promise<Profiles> {
  const stored = (await browser.storage.local.get(KEY))[KEY] as Profiles | undefined;
  return Array.isArray(stored?.list) ? stored : { list: [] };
}

/** The list with the live settings saved into the profile in use. */
async function saved(features: Feature[], { active, list }: Profiles, version: number) {
  const values = await readValues(features);
  return list.map((p) => (p.id === active ? { ...p, schemaVersion: version, values } : p));
}

/** Why `name` cannot be used, or undefined if it can. */
function nameProblem(list: Profile[], name: string, own?: string) {
  if (!name) return t("profileNameMissing");
  if (list.some((p) => p.id !== own && p.name.toLowerCase() === name.toLowerCase())) {
    return t("profileNameTaken", name);
  }
}

/** Keeps the current settings under a new name and uses that profile. */
export async function createProfile(features: Feature[], input: string, list = migrations) {
  const name = input.trim();
  const state = await readProfiles();
  const problem = nameProblem(state.list, name);
  if (problem) return problem;
  const id = crypto.randomUUID();
  const profile = { id, name, schemaVersion: list.length, values: await readValues(features) };
  const profiles = [...(await saved(features, state, list.length)), profile];
  await writeSettings(features, {}, { extra: { [KEY]: { active: id, list: profiles } }, list });
}

export async function renameProfile(id: string, input: string) {
  const name = input.trim();
  const { active, list } = await readProfiles();
  const problem = nameProblem(list, name, id);
  if (problem) return problem;
  const profiles = list.map((p) => (p.id === id ? { ...p, name } : p));
  await browser.storage.local.set({ [KEY]: { active, list: profiles } });
}

/** The live settings stay as they are, also when the profile in use is deleted. */
export async function deleteProfile(id: string) {
  const { active, list } = await readProfiles();
  const profiles = list.filter((p) => p.id !== id);
  await browser.storage.local.set({
    [KEY]: { active: active === id ? undefined : active, list: profiles },
  });
}

/**
 * Saves the live settings into the profile in use and applies the other one, in one write.
 * Running features start and stop from the storage change.
 */
export async function switchProfile(features: Feature[], id: string, list = migrations) {
  const state = await readProfiles();
  const target = state.list.find((p) => p.id === id);
  if (!target || state.active === id) return;
  const profiles = await saved(features, state, list.length);
  await replaceSettings(features, target, {
    // Without a profile in use, the live settings are saved nowhere else.
    reason: profiles.some((p) => p.id === state.active) ? undefined : "profile",
    extra: { [KEY]: { active: id, list: profiles } },
    list,
  });
}
