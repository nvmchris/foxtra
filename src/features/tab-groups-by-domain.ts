import type { Feature } from "../core/feature";
import { getSetting, onSetting, setting } from "../core/settings";
import { autoGroup } from "../shared/auto-group";
import { domainOf } from "../shared/group-plan";

const ID = "tab-groups-by-domain";
const minTabs = setting(
  `${ID}.minTabs`,
  2,
  (v) => typeof v === "number" && Number.isInteger(v) && v >= 1,
);

const grouping = autoGroup(ID, async () => ({ min: await getSetting(minTabs), keyOf: domainOf }));

export const tabGroupsByDomain: Feature = {
  id: ID,
  name: "Group tabs by domain",
  description:
    "Puts ungrouped tabs of one domain into a tab group. Your own groups are not changed, and the groups stay when you switch this off.",
  category: "tabgroups",
  permissions: ["tabs"],
  settings: [
    { setting: minTabs, control: { type: "number", label: "Minimum tabs per group", min: 1 } },
  ],
  listeners: [...grouping.listeners, onSetting(minTabs, () => grouping.sweep())],
  start: grouping.start,
  stop: grouping.stop,
};
