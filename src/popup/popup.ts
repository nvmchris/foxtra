import { reportError } from "../core/errors";
import { features } from "../core/features";
import { getSetting, setSetting } from "../core/settings";
import { readSafeMode, readStatus } from "../core/state";
import { localizePage, t } from "../shared/i18n";
import { renderArrange, rowsOf } from "./arrange";
import { initKeyboardNavigation } from "./keyboard";
import { popupLayout, toLayout } from "./layout";
import { initPresets } from "./presets";
import { arrangeEntries, enabledEntries, renderEntries } from "./render";
import { showSite } from "./site-section";

const list = document.querySelector<HTMLElement>("#features");
const message = document.querySelector<HTMLElement>("#message");
const safeModeNotice = document.querySelector<HTMLElement>("#safe-mode");
const options = document.querySelector<HTMLButtonElement>("#options");
const arrange = document.querySelector<HTMLElement>("#arrange");
const arrangeToggle = document.querySelector<HTMLButtonElement>("#arrange-toggle");

// Saves run one after the other, so that the latest layout is written last.
let saving: Promise<unknown> = Promise.resolve();

async function loadEntries() {
  await saving;
  const safeMode = await readSafeMode();
  const statuses = await readStatus(features);
  return {
    layout: await getSetting(popupLayout),
    safeMode,
    statuses,
    entries: enabledEntries(features, statuses, safeMode),
  };
}

async function show() {
  if (!list || !message) return;
  try {
    const { layout, safeMode, statuses, entries } = await loadEntries();
    if (safeModeNotice) safeModeNotice.hidden = !safeMode;
    renderEntries(list, arrangeEntries(entries, layout), document, reportError);
    message.textContent = entries.length ? "" : t("noFeaturesOn");
    const on = features.filter((f) => statuses.some((s) => s.id === f.id && s.enabled));
    await showSite(on, document);
  } catch (error) {
    message.textContent = t("settingsReadFailed");
    await reportError("popup", "read the settings", error);
  }
}

// Called on click without an await before it, so that Firefox allows opening the page.
options?.addEventListener("click", () => {
  browser.runtime.openOptionsPage().catch(() => {
    if (message) message.textContent = t("optionsUnavailable");
  });
});

let arranging = false;
arrangeToggle?.addEventListener("click", async () => {
  if (!list || !message || !arrange || !arrangeToggle) return;
  arranging = !arranging;
  arrangeToggle.textContent = t(arranging ? "arrangeDone" : "arrangeActions");
  arrangeToggle.setAttribute("aria-expanded", String(arranging));
  list.hidden = arranging;
  arrange.hidden = !arranging;
  if (!arranging) return show();
  // An editor from an earlier visit must not stay usable if this load fails.
  arrange.replaceChildren();
  message.textContent = "";
  try {
    const { layout, entries } = await loadEntries();
    renderArrange(
      arrange,
      rowsOf(entries, layout),
      (rows) => {
        const saved = saving.then(async () =>
          setSetting(popupLayout, toLayout(rows, await getSetting(popupLayout))),
        );
        saving = saved.catch(() => {});
        return saved;
      },
      document,
    );
  } catch (error) {
    message.textContent = t("settingsReadFailed");
    await reportError("popup", "read the settings", error);
  }
});

localizePage();
initKeyboardNavigation(document);
// For a popup that stays open while the access is granted.
browser.permissions.onAdded.addListener(() => show());
show();
initPresets(features, document, show).catch((error) =>
  reportError("popup", "show the presets", error),
);
