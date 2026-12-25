import { features } from "../core/features";
import { readProfiles } from "../core/profiles";
import { readValues, writeSettings } from "../core/snapshot";
import { SYNC_ON } from "../core/sync";
import { planReset } from "./reset";
import { button, element, pageSection } from "./ui";

/** Options section: puts one feature, or all, back to the defaults. */
export function resetSection(main: HTMLElement, all = features) {
  const { section, status, run } = pageSection(
    main,
    "Reset",
    "Back to the defaults: features off, settings and site rules cleared. Saved sessions and other saved data are kept.",
  );
  const label = element("label", "What to reset ");
  const select = element("select");
  const options = [["", "Everything"], ...all.map(({ id, name }) => [id, name])];
  select.append(
    ...options.map(([value, text]) => {
      const option = element("option", text);
      option.value = value;
      return option;
    }),
  );
  label.append(select);
  const reset = button("Reset", () => {
    const targets = select.value ? all.filter((f) => f.id === select.value) : all;
    const what = options.find(([value]) => value === select.value)?.[1] ?? "Everything";
    void run("reset the settings", async () => {
      const { changes, lost } = planReset(targets, await readValues(targets));
      if (!lost.length) return `${what}: already at the defaults.`;
      const { active, list } = await readProfiles();
      const profile = list.find((p) => p.id === active);
      let also = profile ? ` This also changes the profile in use, ${profile.name}.` : "";
      if ((await browser.storage.local.get(SYNC_ON))[SYNC_ON] === true) {
        also += " Your other synced devices are reset too.";
      }
      const question = `Reset ${what}? You lose:\n\n${lost.join("\n")}\n\nThe current settings are backed up first.${also}`;
      if (!window.confirm(question)) return "Nothing was changed.";
      await writeSettings(all, changes, { reason: "reset" });
      return `${what}: reset to the defaults.`;
    });
  });
  section.append(label, reset, status);
}
