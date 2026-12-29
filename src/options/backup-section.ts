import { features } from "../core/features";
import {
  type Backup,
  MAX_BACKUPS,
  readBackups,
  readValues,
  replaceSettings,
  upgradeValues,
} from "../core/snapshot";
import { type MessageKey, t } from "../shared/i18n";
import { formatDateTime } from "../shared/locale";
import {
  askPermissions,
  button,
  element,
  followStorage,
  pageSection,
  replaceItems,
  switchedOn,
} from "./ui";

const REASONS: Record<Backup["reason"], MessageKey> = {
  import: "backupBeforeImport",
  migration: "backupBeforeMigration",
  profile: "backupBeforeProfile",
  reset: "backupBeforeReset",
  restore: "backupBeforeRestore",
  sync: "backupBeforeSync",
};

/** Options section: the kept copies of the settings, each with a restore button. */
export function backupSection(main: HTMLElement, all = features) {
  const { section, status, run } = pageSection(main, t("backups"), t("backupsIntro", MAX_BACKUPS));
  const list = element("ul");
  section.append(list, status);
  followStorage(async () => {
    const now = await readValues(all);
    const items = await Promise.all(
      (await readBackups()).map(async (backup) => {
        // Worked out beforehand: the permission prompt has to come straight from the click.
        const on = switchedOn(all, now, await upgradeValues(all, backup).catch(() => ({})));
        const label = t(
          "backupLabel",
          formatDateTime(backup.time),
          REASONS[backup.reason] ? t(REASONS[backup.reason]) : "",
        );
        const item = element("li", label);
        const restore = button(t("restore"), () => {
          const asked = askPermissions(on);
          void run("restore the backup", async () => {
            await asked;
            await replaceSettings(all, backup, { reason: "restore" });
            return t("backupRestored");
          });
        });
        restore.setAttribute("aria-label", t("restoreBackupFrom", label));
        item.append(restore);
        return item;
      }),
    );
    replaceItems(list, items.length ? items : [element("li", t("backupsNone"))]);
  });
}
