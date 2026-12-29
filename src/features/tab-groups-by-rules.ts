import type { Feature } from "../core/feature";
import { getSetting, onSetting, setting } from "../core/settings";
import { autoGroup } from "../shared/auto-group";
import { t } from "../shared/i18n";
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
  get name() {
    return t("tabGroupsByRulesName");
  },
  get description() {
    return t("tabGroupsByRulesDescription");
  },
  category: "tabgroups",
  permissions: ["tabs"],
  settings: [
    {
      setting: rulesSetting,
      control: {
        type: "list",
        get label() {
          return t("tabGroupsByRulesLabel");
        },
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
