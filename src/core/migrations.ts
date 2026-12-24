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

/** Whether the stored data does not have this code's shape: older, or from a newer version. */
export async function needsMigration(list = migrations) {
  const { [KEY]: version = 0 } = await browser.storage.local.get(KEY);
  return version !== list.length;
}

/** Runs what is missing, in order. If one throws, nothing is written and it is tried again. */
export async function migrate(list = migrations) {
  const before = await browser.storage.local.get(null);
  const from = before[KEY] as number | undefined;
  if (from === list.length) return;
  if (from !== undefined && from > list.length) {
    throw new RangeError(`Stored schema version ${from} is newer than ${list.length}`);
  }
  let after: Data = structuredClone(before);
  for (const migration of list.slice(from ?? 0)) after = await migration(after);
  after[KEY] = list.length;
  // Whatever was written while the migrations ran is newer than their result.
  const now = await browser.storage.local.get(null);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const untouched = (key: string) => same(now[key], before[key]);
  // Only what the migrations changed.
  const changed = Object.entries(after).filter(
    ([key, value]) => !same(value, before[key]) && untouched(key),
  );
  // One write: either the new data and version are stored, or neither.
  await browser.storage.local.set(Object.fromEntries(changed));
  const dropped = Object.keys(before).filter((key) => !(key in after) && untouched(key));
  if (dropped.length) await browser.storage.local.remove(dropped);
}
