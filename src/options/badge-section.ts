import { badgeEnabled } from "../badge";
import { reportError } from "../core/errors";
import { getSetting, isLocked, watchSetting } from "../core/settings";
import { settingRow } from "./controls";
import type { Section } from "./sections";
import { showUndoToast } from "./toast";
import { changeSetting } from "./undo";

const LABEL = "Show the toolbar badge";

export const badgeSection: Section = (main) => {
  const { row, show } = settingRow(
    badgeEnabled.key,
    { type: "switch", label: LABEL },
    async (raw) => {
      try {
        await changeSetting(badgeEnabled, raw === true);
        showUndoToast(`Saved ${LABEL}.`);
      } catch (error) {
        void reportError("core", "options page: save a setting", error);
        return "Could not save this setting.";
      }
    },
  );
  main.append(row);
  const update = async (value: boolean) => show(value, await isLocked(badgeEnabled));
  watchSetting(badgeEnabled, update);
  getSetting(badgeEnabled)
    .then(update)
    .catch((error) => void reportError("core", "options page: read a setting", error));
};
