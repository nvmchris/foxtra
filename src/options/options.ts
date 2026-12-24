import { reportError } from "../core/errors";
import type { Feature } from "../core/feature";
import { features } from "../core/features";
import { enableFeature } from "../core/permissions";
import {
  type FeatureStatus,
  isStateKey,
  readSafeMode,
  readStatus,
  setEnabled,
} from "../core/state";
import { groupByCategory, stopReason } from "./render";
import * as sections from "./sections";

const root = document.getElementById("features") as HTMLElement;
const pageError = document.getElementById("error") as HTMLElement;
/** Why the last attempt to switch a feature failed, shown until the next change. */
const notes = new Map<string, string>();
let statuses = new Map<string, FeatureStatus>();
let safeMode = false;
/** Rows are built once and updated in place, so that typed text, focus and the like survive. */
const rows = new Map<string, (status: FeatureStatus) => void>();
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
  item.append(head, paragraph(feature.description), reason, grant, note);

  rows.set(feature.id, (status) => {
    toggle.disabled = false;
    // The switch shows what the user selected; a stopped feature stays On with its reason below.
    toggle.checked = status.enabled;
    setText(state, status.enabled ? "On" : "Off");
    setText(reason, stopReason(status, safeMode) ?? "");
    const missing = status.missing.permissions.length + status.missing.origins.length;
    const ungranted = status.enabled && missing > 0;
    if (!ungranted && document.activeElement === grant) toggle.focus();
    grant.hidden = !ungranted;
    setText(note, notes.get(feature.id) ?? "");
  });
  return item;
}

async function refresh() {
  const call = ++latest;
  try {
    const list = await readStatus(features);
    const safe = await readSafeMode();
    if (call !== latest) return; // A newer read is on its way.
    safeMode = safe;
    statuses = new Map(list.map((s) => [s.id, s]));
    for (const status of list) rows.get(status.id)?.(status);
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
for (const addSection of Object.values(sections) as sections.Section[]) {
  addSection(root.parentElement as HTMLElement);
}

browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && Object.keys(changes).some(isStateKey)) changed();
});
browser.permissions.onAdded.addListener(changed);
browser.permissions.onRemoved.addListener(changed);
void refresh();
