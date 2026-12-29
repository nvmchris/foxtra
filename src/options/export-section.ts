import { reportError } from "../core/errors";
import { features } from "../core/features";
import { t } from "../shared/i18n";
import { downloadText } from "./download";
import { buildExport, migrationPending, privateSettings } from "./export";

/** Options section: lists private-looking settings with a checkbox each, then saves the file. */
export function exportSection(main: HTMLElement, all = features) {
  const section = document.createElement("section");
  section.className = "export";
  const heading = document.createElement("h2");
  heading.textContent = t("exportTitle");
  const intro = document.createElement("p");
  intro.textContent = t("exportIntro");
  const listed = document.createElement("p");
  const list = document.createElement("ul");
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const boxes = new Map<string, HTMLInputElement>();
  /** Kept apart from the boxes, so that a new list does not check them again. */
  const excluded = new Set<string>();
  let shown: string | undefined;

  /** Lists the settings that may be private. True if the list was not already shown. */
  const show = (data: Record<string, unknown>) => {
    const found = privateSettings(all, data);
    const keys = found.map(({ key }) => key).join("\n");
    for (const [key, box] of boxes) {
      if (box.checked) excluded.delete(key);
      else excluded.add(key);
    }
    if (keys === shown) return false;
    shown = keys;
    boxes.clear();
    listed.textContent = found.length ? t("exportPrivate") : t("exportNothingPrivate");
    list.replaceChildren(
      ...found.map(({ key, label: text }) => {
        const item = document.createElement("li");
        const label = document.createElement("label");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.checked = !excluded.has(key);
        const name = document.createElement("span");
        name.textContent = text;
        label.append(box, name);
        item.append(label);
        boxes.set(key, box);
        return item;
      }),
    );
    return true;
  };

  const save = async () => {
    const data = await browser.storage.local.get(null);
    if (migrationPending(data)) {
      status.textContent = t("exportNotConverted");
      return;
    }
    // The list must match what is saved.
    if (show(data)) {
      status.textContent = t("exportListChanged");
      return;
    }
    const file = buildExport(all, data, excluded, browser.runtime.getManifest().version);
    downloadText(JSON.stringify(file, null, 2), "foxtra-settings.json");
    status.textContent = t("exportStarted");
  };
  const failed = (error: unknown) => {
    void reportError("core", "options page: export settings", error);
    status.textContent = t("exportFailed");
  };

  const button = document.createElement("button");
  button.type = "button";
  button.textContent = t("exportButton");
  button.addEventListener("click", () => save().catch(failed));

  section.append(heading, intro, listed, list, button, status);
  main.append(section);
  const update = () => browser.storage.local.get(null).then(show).catch(failed);
  browser.storage.onChanged.addListener((_changes, area) => {
    if (area === "local") void update();
  });
  void update();
}
