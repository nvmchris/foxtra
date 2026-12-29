import { features } from "../core/features";
import { t } from "../shared/i18n";
import { readReport, reportText } from "./diagnostics";
import type { Section } from "./sections";

/** Read-only report; the box shows the exact text that the copy button copies. */
export const diagnostics: Section = (main) => {
  const section = document.createElement("section");
  const heading = document.createElement("h2");
  heading.textContent = t("diagnostics");
  const intro = document.createElement("p");
  intro.textContent = t("diagnosticsIntro");
  const label = document.createElement("label");
  label.htmlFor = "diagnostics-report";
  label.textContent = t("diagnosticsReport");
  const report = document.createElement("textarea");
  report.dir = "ltr";
  report.id = "diagnostics-report";
  report.readOnly = true;
  report.rows = 14;
  report.spellcheck = false;
  const empty = document.createElement("p");
  const copy = document.createElement("button");
  copy.type = "button";
  copy.textContent = t("diagnosticsCopy");
  // Live regions exist before their text does, or screen readers may stay silent.
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const problem = document.createElement("p");
  problem.setAttribute("role", "status");
  section.append(heading, intro, label, report, empty, copy, status, problem);
  main.append(section);

  copy.addEventListener("click", () => {
    // No await before this call: the copy must come from the click itself.
    navigator.clipboard.writeText(report.value).then(
      () => {
        status.textContent = t("diagnosticsCopied");
      },
      () => {
        status.textContent = t("diagnosticsCopyFailed");
      },
    );
  });

  let latest = 0;
  async function refresh() {
    const call = ++latest;
    try {
      const data = await readReport(features);
      if (call !== latest) return;
      problem.textContent = "";
      // Typing or selecting is not interrupted; the box catches up when it loses focus.
      if (document.activeElement !== report) report.value = reportText(data);
      empty.textContent = data.errors.length ? "" : t("diagnosticsNoErrors");
    } catch {
      if (call !== latest) return;
      problem.textContent = t("diagnosticsReadFailed");
    }
  }

  report.addEventListener("blur", () => void refresh());
  browser.storage.onChanged.addListener((_changes, area) => {
    if (area === "local") void refresh();
  });
  browser.permissions.onAdded.addListener(() => void refresh());
  browser.permissions.onRemoved.addListener(() => void refresh());
  void refresh();
};
