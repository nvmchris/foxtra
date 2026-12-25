export type Data = Record<string, unknown>;
/** Gets a copy of all of storage.local and returns it in the new shape. */
export type Migration = (data: Data) => Data | Promise<Data>;

/**
 * Append only: the position in this list is the schema version. Never change the shape of
 * `enabled:*` or `core.safeMode`: they are written even when a migration has failed, so
 * that a broken feature can still be switched off.
 */
export const migrations: Migration[] = [];

const KEY = "core.schemaVersion";

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Brings a copy of `data`, stored with schema version `from`, into the current shape. */
export async function upgrade(data: Data, from: number, list = migrations): Promise<Data> {
  if (!Number.isInteger(from) || from < 0 || from > list.length) {
    throw new RangeError(`Schema version ${from} is not between 0 and ${list.length}`);
  }
  let after = structuredClone(data);
  for (const migration of list.slice(from)) after = await migration(after);
  return after;
}

/** More to write together with a migration: a copy of the data that it replaces. */
export type Keep = (before: Data, touched: string[], from: number) => Promise<Data>;

/** Whether the stored data does not have this code's shape: older, or from a newer version. */
export async function needsMigration(list = migrations) {
  const { [KEY]: version = 0 } = await browser.storage.local.get(KEY);
  return version !== list.length;
}

/** Runs what is missing, in order. If one throws, nothing is written and it is tried again. */
export async function migrate(list = migrations, keep?: Keep) {
  const before = await browser.storage.local.get(null);
  const from = before[KEY] as number | undefined;
  if (from === list.length) return;
  const after = await upgrade(before, from ?? 0, list);
  after[KEY] = list.length;
  const touched = Object.keys(before).filter((key) => !same(after[key], before[key]));
  // Nothing to keep if no migration runs, such as after a fresh install.
  const kept = (from ?? 0) < list.length ? await keep?.(before, touched, from ?? 0) : undefined;
  // Whatever was written while the migrations ran is newer than their result.
  const now = await browser.storage.local.get(null);
  const untouched = (key: string) => same(now[key], before[key]);
  // Only what the migrations changed.
  const changed = Object.entries(after).filter(
    ([key, value]) => !same(value, before[key]) && untouched(key),
  );
  // One write: either the new data and version are stored, or neither.
  await browser.storage.local.set({ ...Object.fromEntries(changed), ...kept });
  const dropped = Object.keys(before).filter((key) => !(key in after) && untouched(key));
  if (dropped.length) await browser.storage.local.remove(dropped);
}
