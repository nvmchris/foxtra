import { features } from "../core/features";
import {
  createProfile,
  deleteProfile,
  readProfiles,
  renameProfile,
  switchProfile,
} from "../core/profiles";
import { readValues, upgradeValues } from "../core/snapshot";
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
  const { section, status, run } = pageSection(
    main,
    "Profiles",
    "A profile keeps which features are on, their settings and site rules. Changes you make belong to the profile in use.",
  );
  const list = element("ul");
  const label = element("label", "New profile name ");
  const input = element("input");
  input.type = "text";
  label.append(input);
  const create = button("Create from current settings", () => {
    void run("create the profile", async () => {
      const problem = await createProfile(all, input.value);
      if (problem) return problem;
      input.value = "";
      return "Profile created and in use.";
    });
  });
  section.append(list, label, create, status);

  followStorage(async () => {
    const { active, list: profiles } = await readProfiles();
    const now = await readValues(all);
    const items = await Promise.all(
      profiles.map(async (profile) => {
        const { id, name } = profile;
        const item = element("li", id === active ? `${name} (in use)` : name);
        const named = (text: string, onClick: () => void) => {
          const el = button(text, onClick);
          el.setAttribute("aria-label", `${text} profile ${name}`);
          item.append(el);
        };
        if (id !== active) {
          // Worked out beforehand: the permission prompt has to come straight from the click.
          const on = switchedOn(all, now, await upgradeValues(all, profile).catch(() => ({})));
          named("Switch to", () => {
            const asked = askPermissions(on);
            void run("switch the profile", async () => {
              await asked;
              await switchProfile(all, id);
              return `Now using ${name}.`;
            });
          });
        }
        named("Rename", () => {
          const next = window.prompt("New name for the profile", name);
          if (next !== null) void run("rename the profile", () => renameProfile(id, next));
        });
        named("Delete", () => {
          if (!window.confirm(`Delete the profile ${name}? Its saved settings are lost.`)) return;
          void run("delete the profile", async () => {
            await deleteProfile(id);
            return "Profile deleted.";
          });
        });
        return item;
      }),
    );
    replaceItems(list, items.length ? items : [element("li", "No profiles yet.")]);
  });
}
