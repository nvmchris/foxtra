import { reportError } from "../core/errors";
import { features } from "../core/features";
import { readSafeMode, readStatus } from "../core/state";
import { enabledEntries, renderEntries } from "./render";

const list = document.querySelector<HTMLElement>("#features");
const message = document.querySelector<HTMLElement>("#message");
const safeModeNotice = document.querySelector<HTMLElement>("#safe-mode");
const options = document.querySelector<HTMLButtonElement>("#options");

async function show() {
  if (!list || !message) return;
  try {
    const safeMode = await readSafeMode();
    if (safeModeNotice) safeModeNotice.hidden = !safeMode;
    const entries = enabledEntries(features, await readStatus(features), safeMode);
    renderEntries(list, entries, document, (error) =>
      reportError("popup", "show a section", error),
    );
    message.textContent = entries.length ? "" : "No features are on.";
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
