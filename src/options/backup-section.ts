import { features } from "../core/features";
import {
  type Backup,
  MAX_BACKUPS,
  readBackups,
  readValues,
  replaceSettings,
  upgradeValues,
} from "../core/snapshot";
import {
  askPermissions,
  button,
  element,
  followStorage,
  pageSection,
  replaceItems,
  switchedOn,
} from "./ui";

const REASONS: Record<Backup["reason"], string> = {
  import: "before an import",
  migration: "before an update converted them",
  profile: "before a profile switch",
  reset: "before a reset",
  restore: "before restoring a backup",
  sync: "before the first sync",
};

/** Options section: the kept copies of the settings, each with a restore button. */
export function backupSection(main: HTMLElement, all = features) {
  const { section, status, run } = pageSection(
    main,
    "Backups",
    `The last ${MAX_BACKUPS} copies of your settings, made before they were replaced. Restoring one also backs up the current settings. Saved sessions are not part of a backup.`,
  );
  const list = element("ul");
  section.append(list, status);
  followStorage(async () => {
    const now = await readValues(all);
    const items = await Promise.all(
      (await readBackups()).map(async (backup) => {
        // Worked out beforehand: the permission prompt has to come straight from the click.
        const on = switchedOn(all, now, await upgradeValues(all, backup).catch(() => ({})));
        const label = `${new Date(backup.time).toLocaleString()}, ${REASONS[backup.reason] ?? ""}`;
        const item = element("li", label);
        const restore = button("Restore", () => {
          const asked = askPermissions(on);
          void run("restore the backup", async () => {
            await asked;
            await replaceSettings(all, backup, { reason: "restore" });
            return "Backup restored.";
          });
        });
        restore.setAttribute("aria-label", `Restore the backup from ${label}`);
        item.append(restore);
        return item;
      }),
    );
    replaceItems(list, items.length ? items : [element("li", "No backups yet.")]);
  });
}
