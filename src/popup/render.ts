import type { Feature } from "../core/feature";
import { describeNeeds } from "../core/permissions";
import type { FeatureStatus } from "../core/state";
import type { PopupSection } from "./actions";

export interface Entry {
  name: string;
  section?: PopupSection;
  /** Why a selected feature is not running; unset while it runs. */
  reason?: string;
}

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
    const { name } = feature;
    if (status.active) return [{ name, section: feature.popup?.section }];
    const reason = safeMode
      ? "Not running: safe mode is on."
      : (status.conflict ?? `Not running: needs ${describeNeeds(status.missing)}.`);
    return [{ name, reason }];
  });
}

/** Replaces the list. A section that throws only loses its own content. */
export function renderEntries(
  root: HTMLElement,
  entries: Entry[],
  doc: Document,
  fail: (error: unknown) => void,
) {
  root.replaceChildren(
    ...entries.map(({ name, section, reason }) => {
      const item = doc.createElement("li");
      const label = doc.createElement("p");
      label.textContent = name;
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
          fail(error);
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
      return item;
    }),
  );
}
