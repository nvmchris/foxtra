import { features } from "../core/features";
import {
  createProfile,
  deleteProfile,
  readProfiles,
  renameProfile,
  switchProfile,
} from "../core/profiles";
import { readValues, upgradeValues } from "../core/snapshot";
import { t } from "../shared/i18n";
import {
  askPermissions,
  button,
  element,
  followStorage,
  pageSection,
  replaceItems,
  switchedOn,
} from "./ui";

/** Options section: named sets of settings. */
export function profilesSection(main: HTMLElement, all = features) {
  const { section, status, run } = pageSection(main, t("profiles"), t("profilesIntro"));
  const list = element("ul");
  const label = element("label", t("profileNewName"));
  const input = element("input");
  input.type = "text";
  input.dir = "auto";
  label.append(input);
  const create = button(t("profileCreate"), () => {
    void run("create the profile", async () => {
      const problem = await createProfile(all, input.value);
      if (problem) return problem;
      input.value = "";
      return t("profileCreated");
    });
  });
  section.append(list, label, create, status);

  followStorage(async () => {
    const { active, list: profiles } = await readProfiles();
    const now = await readValues(all);
    const items = await Promise.all(
      profiles.map(async (profile) => {
        const { id, name } = profile;
        const item = element("li", id === active ? t("profileInUse", name) : name);
        const named = (text: string, label: string, onClick: () => void) => {
          const el = button(text, onClick);
          el.setAttribute("aria-label", label);
          item.append(el);
        };
        if (id !== active) {
          // Worked out beforehand: the permission prompt has to come straight from the click.
          const on = switchedOn(all, now, await upgradeValues(all, profile).catch(() => ({})));
          named(t("profileSwitchTo"), t("profileSwitchToName", name), () => {
            const asked = askPermissions(on);
            void run("switch the profile", async () => {
              await asked;
              await switchProfile(all, id);
              return t("profileNowUsing", name);
            });
          });
        }
        named(t("profileRename"), t("profileRenameName", name), () => {
          const next = window.prompt(t("profileRenamePrompt"), name);
          if (next !== null) void run("rename the profile", () => renameProfile(id, next));
        });
        named(t("delete"), t("profileDeleteName", name), () => {
          if (!window.confirm(t("profileDeleteConfirm", name))) return;
          void run("delete the profile", async () => {
            await deleteProfile(id);
            return t("profileDeleted");
          });
        });
        return item;
      }),
    );
    replaceItems(list, items.length ? items : [element("li", t("profilesNone"))]);
  });
}
