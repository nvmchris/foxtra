import type { Feature } from "../core/feature";
import { getSetting, onSetting, setting } from "../core/settings";
import { autoGroup } from "../shared/auto-group";
import { compileRule, firstMatch, isValidRule } from "../shared/url-match";

const ID = "tab-groups-by-rules";
const MAX_RULES = 50;

// Rules in order: the first rule that matches a tab decides its group.
export const rulesSetting = setting<string[]>(
  `${ID}.rules`,
  [],
  (v) => Array.isArray(v) && v.length <= MAX_RULES && v.every(isValidRule),
);

const grouping = autoGroup(ID, async () => {
  const rules = await getSetting(rulesSetting);
  const matchers = rules.map(compileRule);
  return { min: 1, keyOf: (url) => rules[firstMatch(url, matchers)] };
});

export const tabGroupsByRules: Feature = {
  id: ID,
  name: "Group tabs by custom rules",
  description:
    "Puts ungrouped tabs that match a domain or URL pattern into a tab group. The first matching rule wins. Your own groups are not changed. Cannot run with grouping by domain.",
  category: "tabgroups",
  permissions: ["tabs"],
  settings: [
    {
      setting: rulesSetting,
      control: {
        type: "list",
        label: "Rules, one per line (example.com or example.com/docs/*)",
        pattern: "[a-z0-9._~*/?=&%+:-]+",
      },
    },
  ],
  // Both would group the same tabs.
  conflicts: ["tab-groups-by-domain"],
  listeners: [...grouping.listeners, onSetting(rulesSetting, () => grouping.sweep())],
  start: grouping.start,
  stop: grouping.stop,
};
