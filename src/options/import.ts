import type { Feature } from "../core/feature";
import { type Data, migrations, same, upgrade } from "../core/migrations";
import { settingKeys } from "../core/snapshot";

/** The message is meant for the user. */
export class ImportError extends Error {}

export interface Parsed {
  /** In storage-key shape and current schema, only known settings. */
  values: Data;
  /** Keys in the file that no feature has. */
  ignored: string[];
}

const isObject = (value: unknown): value is Data =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Checks a whole export file before anything is changed, and converts older versions. */
export async function parseImport(
  text: string,
  features: Feature[],
  list = migrations,
): Promise<Parsed> {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new ImportError("This is not a JSON file.");
  }
  if (!isObject(file) || !isObject(file.settings) || !isObject(file.features)) {
    throw new ImportError("This is not a Foxtra settings file.");
  }
  const { schemaVersion: version } = file;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 0) {
    throw new ImportError("This is not a Foxtra settings file.");
  }
  if (version > list.length) {
    throw new ImportError("This file is from a newer version of Foxtra. Update Foxtra first.");
  }
  const enabled = Object.entries(file.features).map(([id, on]) => [`enabled:${id}`, on]);
  const data = await upgrade(
    { ...file.settings, ...Object.fromEntries(enabled) },
    version,
    list,
  ).catch(() => {
    throw new ImportError("The file could not be converted to the current format.");
  });
  const keys = settingKeys(features);
  const values: Data = {};
  const ignored: string[] = [];
  for (const [key, value] of Object.entries(data)) {
    const isValid = keys.get(key);
    if (!isValid) ignored.push(key);
    else if (value === null || !isValid(value)) {
      throw new ImportError(`The file has an invalid value for "${key}".`);
    } else values[key] = value;
  }
  return { values, ignored };
}

/** A readable name for every setting key. */
export function settingNames(features: Feature[]) {
  const names = new Map<string, string>();
  for (const feature of features) {
    names.set(`enabled:${feature.id}`, feature.name);
    for (const { setting, control } of feature.settings ?? []) {
      names.set(setting.key, `${feature.name}: ${control.label}`);
    }
    names.set(`${feature.id}.siteRules`, `${feature.name}: Site rules`);
  }
  return names;
}

/** What applying the values would change, one line each. */
export function summarize(features: Feature[], now: Data, { values, ignored }: Parsed) {
  const names = settingNames(features);
  const lines = Object.entries(values)
    .filter(([key, value]) => !same(now[key], value))
    .flatMap(([key, value]) => {
      if (!key.startsWith("enabled:")) return [`Changes ${names.get(key)}`];
      // Absent means off, so "off" over absent is no change.
      if (!value && now[key] !== true) return [];
      return [`Switches ${value ? "on" : "off"} ${names.get(key)}`];
    });
  if (ignored.length) {
    lines.push(`Ignores entries this version does not know: ${ignored.join(", ")}`);
  }
  return lines;
}
