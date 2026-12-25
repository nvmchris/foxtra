import type { Feature } from "../core/feature";
import type { Data } from "../core/migrations";
import { settingKeys } from "../core/snapshot";
import { settingNames } from "./import";

/** The changes that reset `targets`, and what the user loses by them, one line each. */
export function planReset(targets: Feature[], now: Data) {
  const names = settingNames(targets);
  const keys = [...settingKeys(targets).keys()];
  const changes: Data = Object.fromEntries(keys.map((key) => [key, undefined]));
  const lost = keys
    .filter((key) => Object.hasOwn(now, key))
    .flatMap((key) => {
      if (key.startsWith("enabled:")) {
        return now[key] === true ? [`${names.get(key)} is switched off`] : [];
      }
      if (!key.endsWith(".siteRules")) return [`${names.get(key)}: your choice`];
      const count = Object.keys(now[key] as object).length;
      return count ? [`${names.get(key)}: ${count} in total`] : [];
    });
  return { changes, lost };
}
