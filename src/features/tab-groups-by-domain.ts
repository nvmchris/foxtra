import type { Feature } from "../core/feature";
import { getSetting, onSetting, setting } from "../core/settings";
import { autoGroup } from "../shared/auto-group";
import { domainOf } from "../shared/group-plan";
import { t } from "../shared/i18n";

const ID = "tab-groups-by-domain";
const minTabs = setting(
  `${ID}.minTabs`,
  2,
  (v) => typeof v === "number" && Number.isInteger(v) && v >= 1,
);

const grouping = autoGroup(ID, async () => ({ min: await getSetting(minTabs), keyOf: domainOf }));

export const tabGroupsByDomain: Feature = {
  id: ID,
  get name() {
    return t("tabGroupsByDomainName");
  },
  get description() {
    return t("tabGroupsByDomainDescription");
  },
  category: "tabgroups",
  permissions: ["tabs"],
  settings: [
    {
      setting: minTabs,
      control: {
        type: "number",
        get label() {
          return t("tabGroupsByDomainMin");
        },
        min: 1,
      },
    },
  ],
  listeners: [...grouping.listeners, onSetting(minTabs, () => grouping.sweep())],
  start: grouping.start,
  stop: grouping.stop,
};
