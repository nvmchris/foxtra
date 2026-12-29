import { reportError } from "../core/errors";
import type { Feature } from "../core/feature";
import type { Data } from "../core/migrations";
import { needsOf } from "../core/permissions";
import { type MessageKey, t } from "../shared/i18n";

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}

export function button(label: string, onClick: () => void) {
  const el = element("button", label);
  el.type = "button";
  el.addEventListener("click", onClick);
  return el;
}

/** What a section may run; the name goes into the error log. */
const FAILED = {
  "restore the backup": "restoreBackupFailed",
  "import the settings": "importFailed",
  "read the file": "readFileFailed",
  "clear the cached data": "clearCacheFailed",
  "create the profile": "createProfileFailed",
  "switch the profile": "switchProfileFailed",
  "rename the profile": "renameProfileFailed",
  "delete the profile": "deleteProfileFailed",
  "change sync": "changeSyncFailed",
  "reset the settings": "resetFailed",
} as const satisfies Record<string, MessageKey>;

/** A page section with a heading and a live region for results. */
export function pageSection(main: HTMLElement, title: string, intro: string) {
  const section = element("section");
  const status = element("p");
  status.setAttribute("role", "status");
  section.append(element("h2", title), element("p", intro));
  main.append(section);
  /** Runs `task` and shows the text it returns, or that it failed. */
  const run = async (action: keyof typeof FAILED, task: () => Promise<string | undefined>) => {
    status.textContent = "";
    try {
      status.textContent = (await task()) ?? "";
    } catch (error) {
      void reportError("core", `options page: ${action}`, error);
      status.textContent = t(FAILED[action]);
    }
  };
  return { section, status, run };
}

/** Swaps a list's items without dropping keyboard focus. */
export function replaceItems(list: HTMLElement, items: HTMLElement[]) {
  const old = document.activeElement;
  const label = old && list.contains(old) ? old.getAttribute("aria-label") : undefined;
  list.replaceChildren(...items);
  if (label === undefined) return;
  const buttons = [...list.querySelectorAll("button")];
  const next = buttons.find((b) => b.getAttribute("aria-label") === label) ?? buttons[0];
  if (next) return next.focus();
  list.tabIndex = -1;
  list.focus();
}

/** Calls `render` now and after every local storage change. */
export function followStorage(render: () => Promise<unknown>) {
  // One after another, so that an older render never overwrites a newer one.
  let queue: Promise<unknown> = Promise.resolve();
  const update = () => {
    queue = queue
      .then(render)
      .catch((error) => reportError("core", "options page: read the state", error));
  };
  browser.storage.onChanged.addListener((_changes, area) => {
    if (area === "local") update();
  });
  update();
}

/** Features that `values` switches on and that are off now. */
export const switchedOn = (features: Feature[], now: Data, values: Data) =>
  features.filter(({ id }) => values[`enabled:${id}`] === true && now[`enabled:${id}`] !== true);

/**
 * Asks for what these features need. Call it in a click handler with no `await` before it.
 * A refused feature stays selected and offers "Grant permission again".
 */
export function askPermissions(features: Feature[]): Promise<unknown> {
  const permissions = [...new Set(features.flatMap((f) => needsOf(f).permissions))];
  const origins = [...new Set(features.flatMap((f) => needsOf(f).origins))];
  if (!permissions.length && !origins.length) return Promise.resolve();
  return browser.permissions.request({ permissions, origins }).catch(console.error);
}
