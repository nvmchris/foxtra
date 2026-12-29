import type { Feature } from "../core/feature";
import { type Needs, needsOf } from "../core/permissions";
import { t } from "../shared/i18n";
import { formatList } from "../shared/locale";
import { explainHost, explainPermission } from "./permission-text";

export const statusFor = (granted: boolean) => t(granted ? "granted" : "notGranted");

/** Warning text for a removal: names the features that would stop, or nothing. */
export const stopWarning = (names: string[]) =>
  names.length ? t("removingStops", formatList(names)) : "";

interface Item {
  key: string;
  needs: Needs;
  explanation: { title: string; explanation: string };
}

const itemsOf = (feature: Feature): Item[] => {
  const { permissions, origins } = needsOf(feature);
  return [
    ...permissions.map((p) => ({
      key: p,
      needs: { permissions: [p], origins: [] },
      explanation: explainPermission(p) ?? { title: p, explanation: "" },
    })),
    ...origins.map((o) => ({
      key: o,
      needs: { permissions: [], origins: [o] },
      explanation: explainHost(o),
    })),
  ];
};

function element(tag: string, text = "", className = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  return el;
}

/**
 * A "Permissions" disclosure for one feature. `remove` runs in the click handler; `update` shows
 * the current state. `stops(key)` lists the names of running features that need that key.
 */
export function permissionsPanel(feature: Feature, remove: (needs: Needs) => void) {
  const items = itemsOf(feature);
  const details = element("details", "", "permissions");
  const summary = element("summary", t("permissionsCount", items.length));
  details.append(summary);
  details.hidden = items.length === 0; // Features without permissions get no panel.

  const rows = items.map((item) => {
    const row = element("div", "", "permission");
    const title = element("p", item.explanation.title);
    const detail = element("p", item.explanation.explanation);
    const status = element("span", "", "perm-status");
    status.tabIndex = -1; // Focus goes here after a removal.
    const warning = element("p", "", "perm-warning");
    const button = document.createElement("button");
    button.textContent = t("removePermission");
    button.type = "button";
    button.addEventListener("click", () => remove(item.needs));
    row.append(title, detail, status, warning, button);
    details.append(row);
    return { item, status, warning, button };
  });

  const update = (missing: Needs, stops: (key: string) => string[]) => {
    for (const { item, status, warning, button } of rows) {
      const granted =
        !(missing.permissions as string[]).includes(item.key) &&
        !missing.origins.includes(item.key);
      const focused = document.activeElement === button;
      status.textContent = statusFor(granted);
      warning.textContent = granted ? stopWarning(stops(item.key)) : "";
      button.hidden = !granted;
      if (!granted && focused) status.focus();
    }
  };
  return { el: details, update };
}
