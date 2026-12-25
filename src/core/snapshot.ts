import type { Feature } from "./feature";
import { type Data, type Keep, migrations, needsMigration, same, upgrade } from "./migrations";
import type { Setting } from "./settings";
import { siteRulesSetting } from "./site-rules";

/** A feature's declared settings, including its site rules. */
export const settingsOf = (feature: Feature): Setting<unknown>[] => [
  ...(feature.settings ?? []).map(({ setting }) => setting),
  ...(feature.siteRules ? [siteRulesSetting(feature.id)] : []),
];

const isBoolean = (value: unknown) => typeof value === "boolean";

/**
 * Every key that holds a user's choice, with its validator. Backups, imports, resets and
 * profiles touch these keys only, never saved data such as sessions.
 */
export const settingKeys = (features: Feature[]) =>
  new Map<string, (value: unknown) => boolean>(
    features.flatMap((feature) => [
      // Same key as in state.ts.
      [`enabled:${feature.id}`, isBoolean] as const,
      ...settingsOf(feature).map(({ key, isValid }) => [key, isValid] as const),
    ]),
  );

/** Settings in storage-key shape, and the schema version they have. */
export interface Snapshot {
  schemaVersion: number;
  values: Data;
}

export interface Backup extends Snapshot {
  time: number;
  /** What was about to happen. */
  reason: "import" | "migration" | "profile" | "reset" | "restore" | "sync";
}

const BACKUPS = "core.backups";
export const MAX_BACKUPS = 5;

/** Newest first. */
export async function readBackups(): Promise<Backup[]> {
  const { [BACKUPS]: list } = await browser.storage.local.get(BACKUPS);
  return Array.isArray(list) ? list : [];
}

async function withBackup(backup: Backup) {
  const list = await readBackups();
  // The same copy twice would only push an older, different one out.
  const [newest] = list;
  if (newest?.schemaVersion === backup.schemaVersion && same(newest.values, backup.values)) {
    return list;
  }
  return [backup, ...list].slice(0, MAX_BACKUPS);
}

const pick = (data: Data, keys: Iterable<string>): Data =>
  Object.fromEntries(
    [...keys]
      .filter((key) => Object.hasOwn(data, key) && data[key] !== undefined && data[key] !== null)
      .map((key) => [key, data[key]]),
  );

/** The stored settings. Missing keys have their default. */
export async function readValues(features: Feature[]): Promise<Data> {
  const keys = [...settingKeys(features).keys()];
  return pick(await browser.storage.local.get(keys), keys);
}

export interface WriteOptions {
  /** Set to keep a backup of the settings as they are now. */
  reason?: Backup["reason"];
  /** Other keys to store in the same write. */
  extra?: Data;
  list?: typeof migrations;
}

/**
 * Changes several settings at once; `undefined` means back to the default. Everything,
 * the backup included, is one `set`: either all of it is stored or nothing.
 */
export async function writeSettings(
  features: Feature[],
  changes: Data,
  { reason, extra, list = migrations }: WriteOptions = {},
) {
  // Same rule as setSetting: never write over data that has another shape.
  if (await needsMigration(list)) throw new Error("Stored settings have another schema version");
  const keys = settingKeys(features);
  const current = await readValues(features);
  const write: Data = {};
  const cleared: string[] = [];
  for (const [key, value] of Object.entries(changes)) {
    if (!keys.has(key) || same(current[key], value)) continue;
    write[key] = value ?? null;
    if (value === undefined) cleared.push(key);
  }
  if (reason && Object.keys(write).length) {
    const backup = { time: Date.now(), reason, schemaVersion: list.length, values: current };
    write[BACKUPS] = await withBackup(backup);
  }
  await browser.storage.local.set({ ...write, ...extra });
  // Only tidying up: a null already reads as the default.
  if (cleared.length) await browser.storage.local.remove(cleared).catch(console.error);
}

/** The snapshot in the current shape, reduced to known settings with valid values. */
export async function upgradeValues(
  features: Feature[],
  { schemaVersion, values }: Snapshot,
  list = migrations,
): Promise<Data> {
  const data = await upgrade(values, schemaVersion, list);
  const keys = settingKeys(features);
  return Object.fromEntries(
    Object.entries(pick(data, keys.keys())).filter(([key, value]) => keys.get(key)?.(value)),
  );
}

/** Makes the settings equal to the snapshot: what it lacks goes back to the default. */
export async function replaceSettings(
  features: Feature[],
  snapshot: Snapshot,
  options: WriteOptions = {},
) {
  const values = await upgradeValues(features, snapshot, options.list);
  const keys = [...settingKeys(features).keys()];
  await writeSettings(features, Object.fromEntries(keys.map((key) => [key, values[key]])), options);
}

/** For `migrate`: keeps the settings, and whatever else the migrations change, as they were. */
export const migrationBackup =
  (features: Feature[]): Keep =>
  async (before, touched, schemaVersion) => {
    // Old key names are not declared any more, so what the migrations touch is kept too.
    const keys = new Set([...settingKeys(features).keys(), ...touched]);
    const values = pick(
      before,
      [...keys].filter((key) => !key.startsWith("core.")),
    );
    if (!Object.keys(values).length) return {};
    const backup: Backup = { time: Date.now(), reason: "migration", schemaVersion, values };
    return { [BACKUPS]: await withBackup(backup) };
  };
