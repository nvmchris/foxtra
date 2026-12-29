import { SYNC_ERROR, SYNC_ON } from "../core/sync";
import { t } from "../shared/i18n";
import { element, followStorage, pageSection } from "./ui";

/** Options section: opt in to Firefox Sync, and see why it does not work. */
export function syncSection(main: HTMLElement) {
  const { section, status, run } = pageSection(main, t("syncTitle"), t("syncIntro"));
  const label = element("label");
  const toggle = element("input");
  toggle.type = "checkbox";
  toggle.setAttribute("role", "switch");
  toggle.disabled = true; // Until the stored state is read.
  label.append(toggle, element("span", t("syncToggle")));
  toggle.addEventListener("change", () => {
    void run("change sync", async () => {
      await browser.storage.local.set({ [SYNC_ON]: toggle.checked });
      return undefined;
    });
  });
  section.append(label, status);
  followStorage(async () => {
    const state = await browser.storage.local.get([SYNC_ON, SYNC_ERROR]);
    toggle.checked = state[SYNC_ON] === true;
    toggle.disabled = false;
    const error = toggle.checked ? String(state[SYNC_ERROR] ?? "") : "";
    if (status.textContent !== error) status.textContent = error;
  });
}
