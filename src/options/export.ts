import type { Feature } from "../core/feature";
import { migrations } from "../core/migrations";
import type { Setting } from "../core/settings";
import { siteRulesSetting } from "../core/site-rules";
import { t } from "../shared/i18n";

export interface ExportFile {
  /** Schema version of the stored data: what import needs to convert the file. */
  schemaVersion: number;
  extensionVersion: string;
  exportedAt: string;
  settings: Record<string, unknown>;
  features: Record<string, boolean>;
}

export interface Exported {
  setting: Setting<unknown>;
  /** Set if the value may be private: the name it is listed by before saving. */
  privateLabel?: string;
}

/** Settings declared outside any feature. Only what is here or on a feature is exported. */
const otherSettings: Exported[] = [];

function featureSettings(feature: Feature): Exported[] {
  const list: Exported[] = (feature.settings ?? []).map(({ setting, control }) => ({
    setting,
    privateLabel:
      control.type === "text" || control.type === "list"
        ? t("labelledAction", feature.name, control.label)
        : undefined,
  }));
  if (feature.siteRules) {
    list.push({
      setting: siteRulesSetting(feature.id),
      privateLabel: t("siteRulesOf", feature.name),
    });
  }
  return list;
}

/** The exportable settings that are stored and valid. */
const storedSettings = (features: Feature[], data: Record<string, unknown>) =>
  [...features.flatMap(featureSettings), ...otherSettings].filter(
    ({ setting: { key, isValid } }) => Object.hasOwn(data, key) && isValid(data[key]),
  );

/** Stored settings that may hold private data, with their readable names. */
export const privateSettings = (features: Feature[], data: Record<string, unknown>) =>
  storedSettings(features, data).flatMap(({ setting: { key }, privateLabel }) =>
    privateLabel ? [{ key, label: privateLabel }] : [],
  );

/** Same key as in src/core/migrations.ts. */
const storedVersion = (data: Record<string, unknown>) => Number(data["core.schemaVersion"] ?? 0);

/** While true, the stored data still has an old shape. */
export const migrationPending = (data: Record<string, unknown>) =>
  storedVersion(data) < migrations.length;

/** The selection and settings of `features`, without the `excluded` keys. Nothing else. */
export function buildExport(
  features: Feature[],
  data: Record<string, unknown>,
  excluded: ReadonlySet<string>,
  extensionVersion: string,
): ExportFile {
  const selection: Record<string, boolean> = {};
  for (const { id } of features) {
    // Same key as in src/core/state.ts.
    const key = `enabled:${id}`;
    if (Object.hasOwn(data, key)) selection[id] = data[key] === true;
  }
  return {
    schemaVersion: storedVersion(data),
    extensionVersion,
    exportedAt: new Date().toISOString(),
    settings: Object.fromEntries(
      storedSettings(features, data)
        .filter(({ setting }) => !excluded.has(setting.key))
        .map(({ setting }) => [setting.key, data[setting.key]]),
    ),
    features: selection,
  };
}
