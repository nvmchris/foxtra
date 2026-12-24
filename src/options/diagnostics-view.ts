import { features } from "../core/features";
import { readReport, reportText } from "./diagnostics";
import type { Section } from "./sections";

/** Read-only report; the box shows the exact text that the copy button copies. */
export const diagnostics: Section = (main) => {
  const section = document.createElement("section");
  const heading = document.createElement("h2");
  heading.textContent = "Diagnostics";
  const intro = document.createElement("p");
  intro.textContent =
    "Version, features that are on and recent errors. Nothing is sent anywhere. Check the text before you copy it.";
  const label = document.createElement("label");
  label.htmlFor = "diagnostics-report";
  label.textContent = "Report";
  const report = document.createElement("textarea");
  report.id = "diagnostics-report";
  report.readOnly = true;
  report.rows = 14;
  report.spellcheck = false;
  const empty = document.createElement("p");
  const copy = document.createElement("button");
  copy.type = "button";
  copy.textContent = "Copy report";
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
        status.textContent = "Copied.";
      },
      () => {
        status.textContent = "Could not copy. Select the text in the box and copy it yourself.";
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
      empty.textContent = data.errors.length ? "" : "No recent errors.";
    } catch {
      if (call !== latest) return;
      problem.textContent = "Could not read the report. Reload the page to try again.";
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
