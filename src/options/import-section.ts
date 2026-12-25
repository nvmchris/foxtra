import { features } from "../core/features";
import { readValues, writeSettings } from "../core/snapshot";
import { ImportError, type Parsed, parseImport, summarize } from "./import";
import { askPermissions, button, element, pageSection, switchedOn } from "./ui";

/** Far above any real export: stops a wrong file from freezing the page. */
const MAX_BYTES = 1_000_000;

/** Options section: reads an exported file, shows what it would change, then applies it. */
export function importSection(main: HTMLElement, all = features) {
  const { section, status, run } = pageSection(
    main,
    "Import settings",
    "Choose a file made with Export settings. Nothing changes until you confirm, settings that are not in the file stay as they are, and the current settings are backed up first.",
  );
  const label = element("label", "Settings file ");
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

  const apply = button("Apply these changes", () => {
    if (!pending) return;
    const { parsed, on } = pending;
    const asked = askPermissions(on);
    void run("import the settings", async () => {
      await asked;
      await writeSettings(all, parsed.values, { reason: "import" });
      close();
      input.focus(); // The focused button is hidden now.
      return "Settings imported.";
    });
  });
  const cancel = button("Cancel", () => {
    close();
    status.textContent = "Nothing was changed.";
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
      if (file.size > MAX_BYTES) return "This file is too large to be a settings file.";
      try {
        const parsed = await parseImport(await file.text(), all);
        const now = await readValues(all);
        const lines = summarize(all, now, parsed);
        if (!lines.length) return "The file matches your settings. There is nothing to import.";
        list.replaceChildren(...lines.map((line) => element("li", line)));
        pending = { parsed, on: switchedOn(all, now, parsed.values) };
        preview.hidden = false;
        return "Check the changes below, then apply or cancel.";
      } catch (error) {
        if (error instanceof ImportError) return `${error.message} Nothing was changed.`;
        throw error;
      }
    });
  });
  section.append(label, preview, status);
}
