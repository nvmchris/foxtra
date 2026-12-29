import { inConflict } from "../core/conflicts";
import { reportError } from "../core/errors";
import type { Feature } from "../core/feature";
import { describeNeeds, enableFeatures, needsOfAll } from "../core/permissions";
import { getSetting, setSetting, setting } from "../core/settings";
import { readStatus } from "../core/state";
import { t } from "../shared/i18n";
import { formatList } from "../shared/locale";

export const welcomeDone = setting<boolean>(
  "popup.welcomeDone",
  false,
  (value) => typeof value === "boolean",
);

// Ids that are not registered are skipped. Nothing that closes, unloads or mutes on its own.
export const presets = [
  {
    get name() {
      return t("presetOrganize");
    },
    ids: [
      "tab-groups-by-domain",
      "tab-sort",
      "tabs-move-window",
      "merge-windows",
      "tab-unload-manual",
      "tab-lock",
      "tabs-copy-links",
      "tab-snooze",
      "sessions-save",
    ],
  },
  {
    get name() {
      return t("presetFind");
    },
    ids: [
      "tab-sidebar",
      "tab-search",
      "tab-duplicates",
      "audible-tabs",
      "recently-closed",
      "forgotten-tabs",
      "tab-statistics",
    ],
  },
  {
    get name() {
      return t("presetHabits");
    },
    ids: ["tab-duplicate-warning", "tabs-last-used", "tabs-new-position", "tabs-focus-after-close"],
  },
];

/** The presets with at least one registered feature. */
export const availablePresets = (features: Feature[]) =>
  presets
    .map(({ name, ids }) => ({ name, features: features.filter((f) => ids.includes(f.id)) }))
    .filter((preset) => preset.features.length);

/** Call it directly in the click handler: `enableFeatures` asks for permissions. */
export async function applyPreset(members: Feature[], on: Feature[]): Promise<string> {
  const chosen: Feature[] = [];
  for (const feature of members) {
    if (on.includes(feature) || [...on, ...chosen].some((o) => inConflict(feature, o))) continue;
    chosen.push(feature);
  }
  if (!chosen.length) return t("presetNothing");
  const result = await enableFeatures(chosen, on);
  return result.ok ? t("presetSwitchedOn", formatList(chosen.map((f) => f.name))) : result.reason;
}

function renderPresets(
  list: HTMLElement,
  features: Feature[],
  on: Feature[],
  doc: Document,
  done: (text: Promise<string>) => void,
) {
  list.replaceChildren(
    ...availablePresets(features).map((preset) => {
      const item = doc.createElement("li");
      const name = doc.createElement("p");
      name.textContent = preset.name;
      const detail = doc.createElement("p");
      detail.className = "status";
      const needs = describeNeeds(needsOfAll(preset.features));
      const names = formatList(preset.features.map((f) => f.name));
      detail.textContent = needs ? t("presetDetailNeeds", names, needs) : t("presetDetail", names);
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = t("switchOn");
      button.setAttribute("aria-label", t("labelledAction", t("switchOn"), preset.name));
      // No await before `applyPreset`: Firefox only shows the prompt inside the click.
      button.addEventListener("click", () => done(applyPreset(preset.features, on)));
      item.append(name, detail, button);
      return item;
    }),
  );
}

/** Shows the presets on first run, and whenever the Presets button is pressed. */
export async function initPresets(features: Feature[], doc: Document, changed: () => unknown) {
  const section = doc.querySelector<HTMLElement>("#presets");
  const list = doc.querySelector<HTMLElement>("#preset-list");
  const message = doc.querySelector<HTMLElement>("#preset-message");
  const skip = doc.querySelector<HTMLElement>("#presets-skip");
  const toggle = doc.querySelector<HTMLElement>("#presets-toggle");
  if (!section || !list || !message || !skip || !toggle) return;

  const setOpen = (open: boolean) => {
    section.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  };
  const failed = (error: unknown) => {
    message.textContent = t("presetFailed");
    return reportError("popup", "apply a preset", error);
  };
  const render = async () => {
    const statuses = await readStatus(features);
    const on = features.filter((f) => statuses.some((s) => s.id === f.id && s.enabled));
    renderPresets(list, features, on, doc, (text) => {
      text.then(async (result) => {
        message.textContent = result;
        await render();
        await changed();
      }, failed);
    });
    return on;
  };

  toggle.addEventListener("click", () => {
    const open = Boolean(section.hidden);
    setOpen(open);
    message.textContent = "";
    if (open) render().catch(failed);
  });
  skip.addEventListener("click", () => {
    setOpen(false);
    toggle.focus();
    setSetting(welcomeDone, true).catch((error) => reportError("popup", "skip the presets", error));
  });

  const on = await render();
  if (await getSetting(welcomeDone)) return;
  // Someone who has features on is past the first run, also after switching them off again.
  if (on.length) await setSetting(welcomeDone, true);
  else setOpen(true);
}
