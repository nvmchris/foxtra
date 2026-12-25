import { on } from "./feature";
import { readManaged } from "./managed";
import { needsMigration } from "./migrations";

export interface Setting<T> {
  /** `<feature id>.<name>`, used in storage.local. */
  key: string;
  defaultValue: T;
  isValid(value: unknown): boolean;
}

/** Declare settings as constants in the feature file (the popup's: in src/popup/), and only there. */
export const setting = <T>(
  key: string,
  defaultValue: T,
  isValid: (value: unknown) => boolean,
): Setting<T> => ({ key, defaultValue, isValid });

/** The stored value, or a copy of the default if it is missing or invalid. */
const validOr = <T>({ defaultValue, isValid }: Setting<T>, stored: unknown): T =>
  // null is how a reset marks a key, see snapshot.ts.
  stored !== undefined && stored !== null && isValid(stored)
    ? (stored as T)
    : structuredClone(defaultValue);

/** The value an organization enforces, if it is valid. */
async function managedValue<T>(s: Setting<T>) {
  const value = (await readManaged([s.key]))[s.key];
  return value !== undefined && value !== null && s.isValid(value) ? value : undefined;
}

/** Whether the organization enforces this setting. An invalid policy value does not. */
export const isLocked = async <T>(s: Setting<T>) => (await managedValue(s)) !== undefined;

export async function getSetting<T>(s: Setting<T>): Promise<T> {
  return validOr(s, (await managedValue(s)) ?? (await browser.storage.local.get(s.key))[s.key]);
}

export async function setSetting<T>(s: Setting<T>, value: T) {
  if (!s.isValid(value)) throw new TypeError(`Invalid value for setting "${s.key}"`);
  if ((await managedValue(s)) !== undefined) {
    throw new Error(`Setting "${s.key}" is managed by the organization`);
  }
  // After a failed migration or a downgrade, writing could destroy the stored data.
  if (await needsMigration()) throw new Error("Stored settings have another schema version");
  await browser.storage.local.set({ [s.key]: value });
}

type Changes = Record<string, browser.storage.StorageChange>;

const changeHandler =
  <T>(s: Setting<T>, handler: (value: T) => unknown) =>
  (changes: Changes, area: string) => {
    if (area === "local" && Object.hasOwn(changes, s.key)) {
      return managedValue(s).then((managed) =>
        handler(validOr(s, managed ?? changes[s.key].newValue)),
      );
    }
  };

/** For a feature's `listeners`: reacts to changes and can wake the background page. */
export const onSetting = <T>(s: Setting<T>, handler: (value: T) => unknown) =>
  on(() => browser.storage.onChanged, changeHandler(s, handler));

/** For pages and content scripts. Returns a function that stops watching. */
export function watchSetting<T>(s: Setting<T>, handler: (value: T) => unknown) {
  const listener = changeHandler(s, handler);
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
