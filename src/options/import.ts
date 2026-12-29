import type { Feature } from "../core/feature";
import { type Data, migrations, same, upgrade } from "../core/migrations";
import { settingKeys } from "../core/snapshot";
import { t } from "../shared/i18n";
import { formatList } from "../shared/locale";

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
    throw new ImportError(t("importNotJson"));
  }
  if (!isObject(file) || !isObject(file.settings) || !isObject(file.features)) {
    throw new ImportError(t("importNotFoxtra"));
  }
  const { schemaVersion: version } = file;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 0) {
    throw new ImportError(t("importNotFoxtra"));
  }
  if (version > list.length) {
    throw new ImportError(t("importNewer"));
  }
  const enabled = Object.entries(file.features).map(([id, on]) => [`enabled:${id}`, on]);
  const data = await upgrade(
    { ...file.settings, ...Object.fromEntries(enabled) },
    version,
    list,
  ).catch(() => {
    throw new ImportError(t("importNotConverted"));
  });
  const keys = settingKeys(features);
  const values: Data = {};
  const ignored: string[] = [];
  for (const [key, value] of Object.entries(data)) {
    const isValid = keys.get(key);
    if (!isValid) ignored.push(key);
    else if (value === null || !isValid(value)) {
      throw new ImportError(t("importBadValue", key));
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
      names.set(setting.key, t("labelledAction", feature.name, control.label));
    }
    names.set(`${feature.id}.siteRules`, t("siteRulesOf", feature.name));
  }
  return names;
}

/** What applying the values would change, one line each. */
export function summarize(features: Feature[], now: Data, { values, ignored }: Parsed) {
  const names = settingNames(features);
  const lines = Object.entries(values)
    .filter(([key, value]) => !same(now[key], value))
    .flatMap(([key, value]) => {
      if (!key.startsWith("enabled:")) return [t("importChanges", names.get(key) ?? "")];
      // Absent means off, so "off" over absent is no change.
      if (!value && now[key] !== true) return [];
      return [t(value ? "importSwitchesOn" : "importSwitchesOff", names.get(key) ?? "")];
    });
  if (ignored.length) {
    lines.push(t("importIgnored", formatList(ignored)));
  }
  return lines;
}
