import type { Feature } from "../core/feature";
import { plural, t } from "../shared/i18n";

/** Time without typing before the result is announced. */
const ANNOUNCE_DELAY_MS = 500;

/** Features whose name or description contains the query, ignoring case and surrounding space. */
export function filterFeatures<T extends Pick<Feature, "name" | "description">>(
  metas: T[],
  query: string,
): T[] {
  const needle = query.trim().toLowerCase();
  return metas.filter((meta) =>
    [meta.name, meta.description].some((text) => text.toLowerCase().includes(needle)),
  );
}

/** Wires the search field to the feature rows, which must exist already. Rows are only hidden. */
export function setupSearch(features: Feature[]) {
  const input = document.getElementById("search") as HTMLInputElement;
  const status = document.getElementById("search-status") as HTMLElement;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Writes only real changes: screen readers announce every write to a live region. */
  const announce = (text: string) => {
    if (status.textContent !== text) status.textContent = text;
  };

  function apply() {
    const query = input.value.trim();
    const matches = new Set(filterFeatures(features, query));
    const sections = new Map<HTMLElement, boolean>();
    for (const feature of features) {
      const row = document.getElementById(`feature-${feature.id}`) as HTMLElement;
      row.hidden = !matches.has(feature);
      const section = row.closest("section") as HTMLElement;
      sections.set(section, sections.get(section) || !row.hidden);
    }
    for (const [section, visible] of sections) section.hidden = !visible;

    clearTimeout(timer);
    if (!query) return announce("");
    const count = matches.size;
    let text = plural("searchMatches", count, count);
    if (count === 0) text = t("searchNoMatch", query);
    timer = setTimeout(() => announce(text), ANNOUNCE_DELAY_MS);
  }

  input.addEventListener("input", apply);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && input.value !== "") {
      input.value = "";
      apply();
    }
  });
}
