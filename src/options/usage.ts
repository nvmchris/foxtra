import type { Feature } from "../core/feature";
import type { Data } from "../core/migrations";
import { t } from "../shared/i18n";

export interface Usage {
  name: string;
  /** Approximate: keys and values as UTF-8 JSON. Firefox does not report the real size. */
  bytes: number;
  /** Keys that may be deleted at any time: a feature names them `<id>.cache.<name>`. */
  cached: string[];
}

const encoder = new TextEncoder();
const size = ([key, value]: [string, unknown]) =>
  encoder.encode(key + JSON.stringify(value)).length;

const owns = (id: string, key: string) =>
  key === `enabled:${id}` || key.startsWith(`${id}.`) || key.startsWith(`${id}:`);

/** What each feature keeps in storage.local, and last what belongs to none of them. */
export function storageUsage(features: Feature[], data: Data): Usage[] {
  const entries = Object.entries(data);
  const usage = features.map(({ id, name }) => {
    const own = entries.filter(([key]) => owns(id, key));
    return {
      name,
      bytes: own.reduce((sum, entry) => sum + size(entry), 0),
      cached: own.map(([key]) => key).filter((key) => key.startsWith(`${id}.cache.`)),
    };
  });
  const rest = entries.filter(([key]) => !features.some(({ id }) => owns(id, key)));
  const bytes = rest.reduce((sum, entry) => sum + size(entry), 0);
  return [...usage, { name: t("usageSelf"), bytes, cached: [] }];
}
