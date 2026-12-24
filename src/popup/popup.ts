import { reportError } from "../core/errors";
import { features } from "../core/features";
import { readSafeMode, readStatus } from "../core/state";
import { enabledEntries, renderEntries } from "./render";
import { showSite } from "./site-section";

const list = document.querySelector<HTMLElement>("#features");
const message = document.querySelector<HTMLElement>("#message");
const safeModeNotice = document.querySelector<HTMLElement>("#safe-mode");
const options = document.querySelector<HTMLButtonElement>("#options");

async function show() {
  if (!list || !message) return;
  try {
    const safeMode = await readSafeMode();
    if (safeModeNotice) safeModeNotice.hidden = !safeMode;
    const statuses = await readStatus(features);
    const entries = enabledEntries(features, statuses, safeMode);
    renderEntries(list, entries, document, reportError);
    message.textContent = entries.length ? "" : "No features are on.";
    const on = features.filter((f) => statuses.some((s) => s.id === f.id && s.enabled));
    await showSite(on, document);
  } catch (error) {
    message.textContent = "Could not read the settings.";
    await reportError("popup", "read the settings", error);
  }
}

// Called on click without an await before it, so that Firefox allows opening the page.
options?.addEventListener("click", () => {
  browser.runtime.openOptionsPage().catch(() => {
    if (message) message.textContent = "The options page is not available.";
  });
});

show();
