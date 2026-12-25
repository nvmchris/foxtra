import { reportError } from "./errors";
import type { Feature } from "./feature";
import { type Data, migrations, needsMigration, same, upgrade } from "./migrations";
import { readValues, settingKeys, writeSettings } from "./snapshot";

/** Local, so each device decides for itself. Off unless true. */
export const SYNC_ON = "core.sync.on";
export const SYNC_ERROR = "core.sync.error";
/** What this device and the account agreed on last: tells which side changed since. */
const SEEN = "core.sync.seen";
const VERSION = "core.schemaVersion";

const QUOTA =
  "Firefox Sync is full, or a setting is larger than 8 KB. Changes are not synced until they fit.";
const NEWER = "The synced settings are from a newer Foxtra. Update Foxtra on this device.";
const FAILED = "Could not reach Firefox Sync.";

/**
 * A three-way merge per setting, in storage.sync under the same keys as locally. A value
 * the account changed since the last run wins; otherwise a local change is sent.
 */
export async function syncSettings(features: Feature[], list = migrations) {
  const { local, sync } = browser.storage;
  const state = await local.get([SYNC_ON, SEEN, SYNC_ERROR]);
  if (state[SYNC_ON] !== true) {
    if (state[SEEN] || state[SYNC_ERROR]) await local.remove([SEEN, SYNC_ERROR]);
    return;
  }
  if (await needsMigration(list)) return;
  const report = async (message: string) => {
    if (state[SYNC_ERROR] !== message) await local.set({ [SYNC_ERROR]: message });
  };
  const remote = await sync.get(null);
  const version = (remote[VERSION] as number | undefined) ?? list.length;
  if (version > list.length) return report(NEWER);
  const theirs = await upgrade(remote, version, list);
  const mine = await readValues(features);
  // An empty account (first device, or signed out and wiped) is not a reset to copy.
  const seen = (remote[VERSION] === undefined ? {} : (state[SEEN] ?? {})) as Data;

  const take: Data = {};
  const send: Data = {};
  const drop: string[] = [];
  const next: Data = {};
  for (const [key, isValid] of settingKeys(features)) {
    const theirValue = theirs[key] ?? undefined;
    let agreed = seen[key];
    if (theirValue !== undefined && !isValid(theirValue)) {
      // Not usable here: leave both sides as they are.
    } else if (!same(theirValue, agreed)) {
      if (!same(theirValue, mine[key])) take[key] = theirValue;
      agreed = theirValue;
    } else if (!same(mine[key], agreed)) {
      if (mine[key] === undefined) drop.push(key);
      else send[key] = mine[key];
      agreed = mine[key];
    }
    if (agreed !== undefined) next[key] = agreed;
  }
  // A converted account is stored again as a whole, under the current names.
  if (version < list.length) Object.assign(send, next);

  // Not sent, so try again next time.
  const unsent = (key: string) => {
    if (seen[key] === undefined) delete next[key];
    else next[key] = seen[key];
  };
  // Firefox rejects the whole write for one item over 8 KB, so such a one stays behind.
  const tooBig = Object.keys(send).filter(
    (key) => new TextEncoder().encode(key + JSON.stringify(send[key])).length > 8192,
  );
  for (const key of tooBig) {
    delete send[key];
    unsent(key);
  }

  let error: string | undefined = tooBig.length ? QUOTA : undefined;
  try {
    if (Object.keys(send).length || remote[VERSION] !== list.length) {
      await sync.set({ ...send, [VERSION]: list.length });
    }
    if (drop.length) await sync.remove(drop);
  } catch (failure) {
    error = /quota/i.test(String(failure)) ? QUOTA : FAILED;
    for (const key of [...Object.keys(send), ...drop]) unsent(key);
  }
  const sameError = (state[SYNC_ERROR] ?? "") === (error ?? "");
  const unchanged = state[SEEN] && same(state[SEEN], next) && sameError;
  if (!Object.keys(take).length && unchanged) return;
  await writeSettings(features, take, {
    // Only the first run can replace many settings the user never synced.
    reason: state[SEEN] ? undefined : "sync",
    extra: { [SEEN]: next, [SYNC_ERROR]: error ?? "" },
    list,
  });
}

/** Call synchronously from the background script. Runs after `ready`, one at a time. */
export function startSync(features: Feature[], ready: Promise<unknown>) {
  const keys = settingKeys(features);
  let queue = ready;
  const run = () => {
    queue = queue
      .then(() => syncSettings(features))
      .catch(async (error) => {
        await reportError("core", "sync settings", error);
        await browser.storage.local.set({ [SYNC_ERROR]: FAILED });
      })
      .catch(console.error);
  };
  browser.storage.onChanged.addListener((changes, area) => {
    const relevant = (key: string) => key === SYNC_ON || keys.has(key);
    if (area === "sync" || (area === "local" && Object.keys(changes).some(relevant))) run();
  });
  run();
}
