import { reportError } from "../core/errors";
import type { Control, Feature } from "../core/feature";
import { features } from "../core/features";
import { enableFeature, type Needs, needsOf } from "../core/permissions";
import { getSetting, isLocked, type Setting } from "../core/settings";
import {
  type FeatureStatus,
  isStateKey,
  readSafeMode,
  readStatus,
  setEnabled,
} from "../core/state";
import { settingRow } from "./controls";
import { parseHash } from "./hash";
import { permissionsPanel } from "./permissions-view";
import { groupByCategory, stopReason } from "./render";
import { setupSearch } from "./search";
import * as sections from "./sections";
import { showUndoToast } from "./toast";
import { changeSetting } from "./undo";
import { validateValue } from "./validate";

const root = document.getElementById("features") as HTMLElement;
const pageError = document.getElementById("error") as HTMLElement;
const notice = document.getElementById("notice") as HTMLElement;
/** Feature id to its row, for the address hash. Looked up by key only, never built into a selector. */
const featureRows = new Map<string, HTMLElement>();
/** Why the last attempt to switch a feature failed, shown until the next change. */
const notes = new Map<string, string>();
let statuses = new Map<string, FeatureStatus>();
let safeMode = false;
/** Rows are built once and updated in place, so that typed text, focus and the like survive. */
const rows = new Map<string, (status: FeatureStatus) => void>();
const settings = features.flatMap((feature) => feature.settings ?? []);
/** Shows the stored value of a setting, by key. */
const fields = new Map<string, (value: unknown, locked: boolean) => void>();
let latest = 0;

/** Writes only real changes: screen readers announce every write to a live region. */
function setText(el: HTMLElement, text: string) {
  if (el.textContent !== text) el.textContent = text;
}

function finish(feature: Feature, note?: string) {
  if (note) notes.set(feature.id, note);
  else notes.delete(feature.id);
  return refresh();
}

function failed(feature: Feature, action: string, error: unknown) {
  void reportError(feature.id, `options page: ${action}`, error);
  return finish(feature, `Could not ${action} ${feature.name}.`);
}

function turnOn(feature: Feature) {
  // A locked feature is on already: only ask for what it needs, and store nothing.
  if (statuses.get(feature.id)?.locked) {
    return browser.permissions.request(needsOf(feature)).then(
      () => finish(feature),
      (error) => failed(feature, "switch on", error),
    );
  }
  // No await before this call: Firefox only shows the permission prompt inside the click.
  const on = features.filter((f) => statuses.get(f.id)?.enabled);
  return enableFeature(feature, on).then(
    (result) => finish(feature, result.ok ? undefined : result.reason),
    (error) => failed(feature, "switch on", error),
  );
}

function turnOff(feature: Feature) {
  return setEnabled(feature.id, false).then(
    () => finish(feature),
    (error) => failed(feature, "switch off", error),
  );
}

/** Resolves to the error to show next to the control, or undefined once saved. */
async function saveSetting(feature: Feature, s: Setting<unknown>, control: Control, raw: unknown) {
  const checked = validateValue(control, raw);
  if (!checked.ok) return checked.message;
  try {
    await changeSetting(s, checked.value);
    showUndoToast(`Saved ${control.label}.`);
  } catch (error) {
    void reportError(feature.id, "options page: save a setting", error);
    return "Could not save this setting.";
  }
}

/**
 * Removes permissions (no user gesture needed, but it runs from a click). Running features that
 * need them are switched off, so the switch shows Off as the permission is gone.
 */
function removeNeeds(feature: Feature, needs: Needs) {
  const usesAny = (f: Feature) => {
    const n = needsOf(f);
    return (
      n.permissions.some((p) => needs.permissions.includes(p)) ||
      n.origins.some((o) => needs.origins.includes(o))
    );
  };
  const stopping = features.filter((f) => statuses.get(f.id)?.enabled && usesAny(f));
  return browser.permissions.remove(needs).then(
    async (removed) => {
      if (!removed)
        return finish(feature, `Firefox did not remove a permission of ${feature.name}.`);
      for (const other of stopping) await setEnabled(other.id, false);
      return finish(feature);
    },
    (error) => {
      void reportError(feature.id, "options page: remove permission", error);
      return finish(feature, `Could not remove a permission of ${feature.name}.`);
    },
  );
}

/** Names of the features that are on and need `key` (a permission or a host pattern). */
function stopsOn(key: string) {
  return features
    .filter((f) => {
      const n = needsOf(f);
      return (
        statuses.get(f.id)?.enabled && ([...n.permissions, ...n.origins] as string[]).includes(key)
      );
    })
    .map((f) => f.name);
}

function button(label: string, onClick: () => void) {
  const el = document.createElement("button");
  el.type = "button";
  el.textContent = label;
  el.addEventListener("click", onClick);
  return el;
}

function paragraph(text: string, role?: string) {
  const el = document.createElement("p");
  el.textContent = text;
  if (role) el.setAttribute("role", role);
  return el;
}

function renderFeatureRow(feature: Feature) {
  const item = document.createElement("li");
  item.className = "feature";
  item.id = `feature-${feature.id}`;
  item.setAttribute("tabindex", "-1"); // Focusable by script, for the address hash.
  featureRows.set(feature.id, item);

  const head = document.createElement("div");
  head.className = "feature-head";
  const label = document.createElement("label");
  const toggle = document.createElement("input");
  toggle.type = "checkbox";
  toggle.setAttribute("role", "switch");
  toggle.disabled = true; // Until the stored state is read.
  toggle.addEventListener("change", () => {
    void (toggle.checked ? turnOn(feature) : turnOff(feature));
  });
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = feature.name;
  label.append(toggle, name);
  const state = document.createElement("span");
  state.className = "state";
  head.append(label, state);

  // Live regions exist before their text does, or screen readers may stay silent.
  const reason = paragraph("", "status");
  const grant = button("Grant permission again", () => void turnOn(feature));
  grant.hidden = true;
  const note = paragraph("", "status");
  const permissions = permissionsPanel(feature, (needs) => void removeNeeds(feature, needs));
  item.append(head, paragraph(feature.description), reason, grant, permissions.el, note);
  for (const { setting, control } of feature.settings ?? []) {
    const field = settingRow(setting.key, control, (raw) =>
      saveSetting(feature, setting, control, raw),
    );
    fields.set(setting.key, field.show);
    item.append(field.row);
  }

  rows.set(feature.id, (status) => {
    toggle.disabled = status.locked === true;
    // The switch shows what the user selected; a stopped feature stays On with its reason below.
    toggle.checked = status.enabled;
    const by = status.locked ? ", set by your organization" : "";
    setText(state, `${status.enabled ? "On" : "Off"}${by}`);
    setText(reason, stopReason(status, safeMode) ?? "");
    const missing = status.missing.permissions.length + status.missing.origins.length;
    const ungranted = status.enabled && missing > 0;
    if (!ungranted && document.activeElement === grant) toggle.focus();
    grant.hidden = !ungranted;
    setText(note, notes.get(feature.id) ?? "");
    permissions.update(status.missing, stopsOn);
  });
  return item;
}

async function refresh() {
  const call = ++latest;
  try {
    const list = await readStatus(features);
    const safe = await readSafeMode();
    const values = await Promise.all(settings.map(({ setting }) => getSetting(setting)));
    const locks = await Promise.all(settings.map(({ setting }) => isLocked(setting)));
    if (call !== latest) return; // A newer read is on its way.
    safeMode = safe;
    statuses = new Map(list.map((s) => [s.id, s]));
    for (const status of list) rows.get(status.id)?.(status);
    settings.forEach(({ setting }, i) => {
      fields.get(setting.key)?.(values[i], locks[i]);
    });
    setText(pageError, "");
  } catch (error) {
    if (call !== latest) return;
    setText(pageError, "Could not read the current state. Reload the page to try again.");
    void reportError("core", "options page: read the state", error);
  }
}

/** Something changed, here or elsewhere, so old failure messages no longer apply. */
function changed() {
  notes.clear();
  void refresh();
}

root.append(
  ...groupByCategory(features).map((group) => {
    const section = document.createElement("section");
    const heading = document.createElement("h2");
    heading.textContent = group.title;
    const list = document.createElement("ul");
    list.append(...group.items.map(renderFeatureRow));
    section.append(heading, list);
    return section;
  }),
);
setupSearch(features);

/** Scrolls to and focuses the feature named in the address hash, or says that none matches. */
function openFromHash() {
  const raw = location.hash.slice(1);
  if (raw === "") {
    setText(notice, "");
    return;
  }
  const id = parseHash(location.hash);
  const row = id === null ? undefined : featureRows.get(id);
  if (!row) {
    setText(notice, `No feature called "${id ?? raw}". Showing all settings.`);
    return;
  }
  setText(notice, "");
  // A search filter may be hiding the row.
  if (row.hidden) {
    const search = document.getElementById("search") as HTMLInputElement;
    search.value = "";
    search.dispatchEvent(new Event("input"));
  }
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  row.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  row.focus({ preventScroll: true });
}

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (Object.keys(changes).some(isStateKey)) changed();
  else if (settings.some(({ setting }) => setting.key in changes)) void refresh();
});
browser.permissions.onAdded.addListener(changed);
browser.permissions.onRemoved.addListener(changed);
window.addEventListener("hashchange", openFromHash);
openFromHash();
void refresh();
// Last, so that the page reads and follows the state before any section does.
for (const addSection of Object.values(sections) as sections.Section[]) {
  addSection(root.parentElement as HTMLElement);
}
