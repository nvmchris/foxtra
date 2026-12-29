import { features } from "../core/features";
import { readValues, writeSettings } from "../core/snapshot";
import { t } from "../shared/i18n";
import { ImportError, type Parsed, parseImport, summarize } from "./import";
import { askPermissions, button, element, pageSection, switchedOn } from "./ui";

/** Far above any real export: stops a wrong file from freezing the page. */
const MAX_BYTES = 1_000_000;

/** Options section: reads an exported file, shows what it would change, then applies it. */
export function importSection(main: HTMLElement, all = features) {
  const { section, status, run } = pageSection(main, t("importTitle"), t("importIntro"));
  const label = element("label", t("importFileLabel"));
  const input = element("input");
  input.type = "file";
  input.accept = ".json,application/json";
  label.append(input);
  const list = element("ul");
  const preview = element("div");
  let pending: { parsed: Parsed; on: ReturnType<typeof switchedOn> } | undefined;
  const close = () => {
    pending = undefined;
    preview.hidden = true;
    input.value = "";
  };

  const apply = button(t("importApply"), () => {
    if (!pending) return;
    const { parsed, on } = pending;
    const asked = askPermissions(on);
    void run("import the settings", async () => {
      await asked;
      await writeSettings(all, parsed.values, { reason: "import" });
      close();
      input.focus(); // The focused button is hidden now.
      return t("importDone");
    });
  });
  const cancel = button(t("cancel"), () => {
    close();
    status.textContent = t("nothingChanged");
    input.focus();
  });
  preview.append(list, apply, cancel);
  preview.hidden = true;

  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (!file) return;
    pending = undefined;
    preview.hidden = true;
    void run("read the file", async () => {
      if (file.size > MAX_BYTES) return t("importTooLarge");
      try {
        const parsed = await parseImport(await file.text(), all);
        const now = await readValues(all);
        const lines = summarize(all, now, parsed);
        if (!lines.length) return t("importNoDifference");
        list.replaceChildren(...lines.map((line) => element("li", line)));
        pending = { parsed, on: switchedOn(all, now, parsed.values) };
        preview.hidden = false;
        return t("importCheck");
      } catch (error) {
        if (error instanceof ImportError) return t("importRefused", error.message);
        throw error;
      }
    });
  });
  section.append(label, preview, status);
}
