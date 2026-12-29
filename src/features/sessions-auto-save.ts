import { onAlarm, scheduleAlarm } from "../core/alarms";
import type { Feature } from "../core/feature";
import { getSetting, onSetting, setting } from "../core/settings";
import { t } from "../shared/i18n";
import { autoSave } from "./sessions-save";

const ID = "sessions-auto-save";
const SAVE = "save";

const isCount = (max: number) => (value: unknown) =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max;

export const intervalMinutes = setting(`${ID}.intervalMinutes`, 10, isCount(1440));
export const copies = setting(`${ID}.copies`, 10, isCount(100));

const schedule = async () =>
  scheduleAlarm(ID, SAVE, { periodInMinutes: await getSetting(intervalMinutes) });

export const sessionsAutoSave: Feature = {
  id: ID,
  get name() {
    return t("sessionsAutoSaveName");
  },
  get description() {
    return t("sessionsAutoSaveDescription");
  },
  category: "sessions",
  // "cookies" lets the container of each tab be saved.
  permissions: ["tabs", "cookies", "tabGroups"],
  settings: [
    {
      setting: intervalMinutes,
      control: {
        type: "number",
        get label() {
          return t("sessionsAutoSaveInterval");
        },
        min: 1,
        max: 1440,
      },
    },
    {
      setting: copies,
      control: {
        type: "number",
        get label() {
          return t("sessionsAutoSaveCopies");
        },
        min: 1,
        max: 100,
      },
    },
  ],
  listeners: [
    onAlarm(ID, SAVE, async () => autoSave(await getSetting(copies))),
    onSetting(intervalMinutes, schedule),
  ],
  // Not saved here: start also runs while Firefox may still be opening its windows.
  start: schedule,
  stop: () => {},
};
