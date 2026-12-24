import { reportError } from "../core/errors";
import { readSafeMode, setSafeMode } from "../core/state";
import type { Section } from "./sections";

export const safeModeSection: Section = (main) => {
  const section = document.createElement("section");
  const heading = document.createElement("h2");
  heading.textContent = "Safe mode";
  const label = document.createElement("label");
  const toggle = document.createElement("input");
  toggle.type = "checkbox";
  toggle.setAttribute("role", "switch");
  toggle.disabled = true; // Until the stored state is read.
  const text = document.createElement("span");
  text.textContent = "Stop all features";
  label.append(toggle, text);
  const hint = document.createElement("p");
  hint.textContent = "Switch safe mode off to get the features you selected back.";
  const note = document.createElement("p");
  note.setAttribute("role", "status");
  section.append(heading, label, hint, note);
  main.append(section);

  const refresh = async () => {
    toggle.checked = await readSafeMode();
    toggle.disabled = false;
  };
  const failed = (error: unknown) => {
    note.textContent = "Could not change or read safe mode. Reload the page to try again.";
    void reportError("core", "options page: safe mode", error);
  };
  toggle.addEventListener("change", () => {
    note.textContent = "";
    setSafeMode(toggle.checked).catch((error) => {
      failed(error);
      return refresh().catch(failed);
    });
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && Object.keys(changes).includes("core.safeMode")) refresh().catch(failed);
  });
  refresh().catch(failed);
};
