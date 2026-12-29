import { features } from "../core/features";
import { readProfiles } from "../core/profiles";
import { readValues, writeSettings } from "../core/snapshot";
import { SYNC_ON } from "../core/sync";
import { t } from "../shared/i18n";
import { planReset } from "./reset";
import { button, element, pageSection } from "./ui";

/** Options section: puts one feature, or all, back to the defaults. */
export function resetSection(main: HTMLElement, all = features) {
  const { section, status, run } = pageSection(main, t("reset"), t("resetIntro"));
  const label = element("label", t("resetWhat"));
  const select = element("select");
  const options = [["", t("resetEverything")], ...all.map(({ id, name }) => [id, name])];
  select.append(
    ...options.map(([value, text]) => {
      const option = element("option", text);
      option.value = value;
      return option;
    }),
  );
  label.append(select);
  const reset = button(t("reset"), () => {
    const targets = select.value ? all.filter((f) => f.id === select.value) : all;
    const what = options.find(([value]) => value === select.value)?.[1] ?? t("resetEverything");
    void run("reset the settings", async () => {
      const { changes, lost } = planReset(targets, await readValues(targets));
      if (!lost.length) return t("resetNothing", what);
      const { active, list } = await readProfiles();
      const profile = list.find((p) => p.id === active);
      let also = profile ? t("resetAlsoProfile", profile.name) : "";
      if ((await browser.storage.local.get(SYNC_ON))[SYNC_ON] === true) {
        also += t("resetAlsoSync");
      }
      const question = t("resetQuestion", what, lost.join("\n"), also);
      if (!window.confirm(question)) return t("nothingChanged");
      await writeSettings(all, changes, { reason: "reset" });
      return t("resetDone", what);
    });
  });
  section.append(label, reset, status);
}
