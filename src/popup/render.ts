import type { Feature } from "../core/feature";
import { describeNeeds } from "../core/permissions";
import type { FeatureStatus } from "../core/state";
import { type Availability, availabilityOf, type PopupAction, type PopupSection } from "./actions";
import { keyOf, ordered, type PopupLayout } from "./layout";

export interface Entry {
  id: string;
  name: string;
  section?: PopupSection;
  /** Why a selected feature is not running; unset while it runs. */
  reason?: string;
  /** A promise while `available()` is being asked. */
  actions: { action: PopupAction; availability: Availability | Promise<Availability> }[];
}

type Fail = (feature: string, action: string, error: unknown) => void;

/** The features the user has turned on, in registry order. */
export function enabledEntries(
  features: Feature[],
  statuses: FeatureStatus[],
  safeMode = false,
): Entry[] {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  return features.flatMap((feature): Entry[] => {
    const status = byId.get(feature.id);
    if (!status?.enabled) return [];
    const { id, name } = feature;
    if (!status.active) {
      const reason = safeMode
        ? "Not running: safe mode is on."
        : (status.conflict ?? `Not running: needs ${describeNeeds(status.missing)}.`);
      return [{ id, name, reason, actions: [] }];
    }
    const actions = (feature.popup?.actions ?? []).map((action) => ({
      action,
      // Not awaited: the list is shown at once and each action settles on its own.
      availability: action.available ? availabilityOf(action) : ({ ok: true } as const),
    }));
    return [{ id, name, section: feature.popup?.section, actions }];
  });
}

/**
 * Actions in the saved order, without the hidden ones; features are ordered by their first action.
 * shortcut: actions of two features cannot interleave, the list is grouped by feature.
 */
export function arrangeEntries(entries: Entry[], layout: PopupLayout): Entry[] {
  const rank = (entry: Entry) => {
    const ranks = entry.actions.map((row) => layout.order.indexOf(keyOf(entry.id, row.action.id)));
    return Math.min(layout.order.length, ...ranks.filter((i) => i >= 0));
  };
  return entries
    .map((entry) => ({
      ...entry,
      actions: ordered(
        entry.actions.map((row) => ({ ...row, key: keyOf(entry.id, row.action.id) })),
        layout,
      ).filter((row) => !layout.hidden.includes(row.key)),
    }))
    .sort((a, b) => rank(a) - rank(b));
}

let noteCount = 0;

/** Replaces the list. A section or action that throws only loses its own content. */
export function renderEntries(root: HTMLElement, entries: Entry[], doc: Document, fail: Fail) {
  root.replaceChildren(
    ...entries.map((entry) => {
      const { section, reason } = entry;
      const item = doc.createElement("li");
      const label = doc.createElement("p");
      label.textContent = entry.name;
      item.append(label);
      if (reason) {
        const note = doc.createElement("p");
        note.className = "status";
        note.textContent = reason;
        item.append(note);
      }
      if (section) {
        const heading = doc.createElement("h2");
        const body = doc.createElement("div");
        item.append(heading, body);
        const failed = (error: unknown) => {
          fail(entry.id, "show a section", error);
          body.textContent = "This section could not be shown.";
        };
        try {
          heading.textContent = section.title;
          // Not awaited: a slow section must not hold back the others.
          Promise.resolve(section.render(body)).catch(failed);
        } catch (error) {
          failed(error);
        }
      }
      for (const row of entry.actions) item.append(renderAction(row, entry.id, doc, fail));
      return item;
    }),
  );
}

function renderAction(
  { action, availability }: Entry["actions"][number],
  featureId: string,
  doc: Document,
  fail: Fail,
): HTMLElement {
  const row = doc.createElement("div");
  const button = doc.createElement("button");
  button.type = "button";
  button.textContent = action.label;
  // Visible text, not a tooltip: a disabled button cannot show one.
  const note = doc.createElement("p");
  note.className = "status";
  note.id = `popup-note-${++noteCount}`;
  note.setAttribute("aria-live", "polite");
  row.append(button, note);

  const settle = (result: Availability) => {
    button.disabled = !result.ok;
    note.textContent = result.ok ? "" : result.reason;
    if (!result.ok) button.setAttribute("aria-describedby", note.id);
  };
  if ("then" in availability) {
    button.disabled = true;
    note.textContent = "Checking...";
    availability.then(settle);
  } else {
    settle(availability);
  }
  // aria-disabled instead of disabled while running, so the button keeps keyboard focus.
  let busy = false;
  button.addEventListener("click", async () => {
    if (busy || button.disabled) return;
    busy = true;
    button.setAttribute("aria-disabled", "true");
    note.textContent = "Running...";
    try {
      const result = await action.run();
      note.textContent = typeof result === "string" && result ? result : "Done.";
    } catch (error) {
      note.textContent = `${action.label} failed.`;
      fail(featureId, "run an action", error);
    } finally {
      busy = false;
      button.setAttribute("aria-disabled", "false");
    }
  });
  button.setAttribute("aria-disabled", "false");
  return row;
}
