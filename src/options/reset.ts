import type { Feature } from "../core/feature";
import type { Data } from "../core/migrations";
import { settingKeys } from "../core/snapshot";
import { t } from "../shared/i18n";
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
        return now[key] === true ? [t("resetSwitchedOff", names.get(key) ?? "")] : [];
      }
      if (!key.endsWith(".siteRules")) return [t("resetChoice", names.get(key) ?? "")];
      const count = Object.keys(now[key] as object).length;
      return count ? [t("resetCount", names.get(key) ?? "", count)] : [];
    });
  return { changes, lost };
}
