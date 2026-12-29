import type { Feature } from "../core/feature";
import type { PopupSection } from "../popup/actions";
import { t } from "../shared/i18n";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type Counted = Partial<Pick<browser.tabs.Tab, "url" | "windowId" | "lastAccessed" | "incognito">>;

/** Ms since the tab was last shown; undefined if unknown. Forgotten tabs (#67) reuse it. */
export const tabAgeMs = (tab: Pick<Counted, "lastAccessed">, now: number) =>
  tab.lastAccessed === undefined ? undefined : Math.max(0, now - tab.lastAccessed);

export function ageBucket(ageMs: number): string {
  if (ageMs < HOUR) return t("ageUnderHour");
  if (ageMs < DAY) return t("ageUnderDay");
  if (ageMs < 7 * DAY) return t("ageUnderWeek");
  return t("ageOverWeek");
}

const buckets = () => [t("ageUnderHour"), t("ageUnderDay"), t("ageUnderWeek"), t("ageOverWeek")];

export function domainOf(url: string | undefined): string {
  try {
    return new URL(url ?? "").hostname || t("restrictedDomain");
  } catch {
    return t("restrictedDomain");
  }
}

export interface Stats {
  total: number;
  /** Sorted by count, then name. */
  domains: [string, number][];
  /** One count per window, in the order Firefox lists the windows. */
  windows: number[];
  /** Fixed order; "Unknown" only if some tab has no access time. */
  ages: [string, number][];
}

/** Counts the normal (not private) tabs. Pure, so that it can be tested without a browser. */
export function summarize(tabs: Counted[], now: number): Stats {
  const shown = tabs.filter((tab) => !tab.incognito);
  const domains = new Map<string, number>();
  const windows = new Map<number, number>();
  const ages = new Map<string, number>(buckets().map((name) => [name, 0]));
  for (const tab of shown) {
    const domain = domainOf(tab.url);
    domains.set(domain, (domains.get(domain) ?? 0) + 1);
    const window = tab.windowId ?? -1;
    windows.set(window, (windows.get(window) ?? 0) + 1);
    const age = tabAgeMs(tab, now);
    const bucket = age === undefined ? t("ageUnknown") : ageBucket(age);
    ages.set(bucket, (ages.get(bucket) ?? 0) + 1);
  }
  return {
    total: shown.length,
    domains: [...domains].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    windows: [...windows.values()],
    ages: [...ages].filter(([name, count]) => count > 0 || buckets().includes(name)),
  };
}

function list(doc: Document, title: string, rows: [string, number][]) {
  const heading = doc.createElement("h3");
  heading.textContent = title;
  const items = rows.map(([label, count]) => {
    const item = doc.createElement("li");
    item.textContent = t("countRow", label, count);
    return item;
  });
  const ul = doc.createElement("ul");
  ul.replaceChildren(...items);
  return [heading, ul];
}

const tabStatsSection: PopupSection = {
  get title() {
    return t("tabStatsName");
  },
  render(el) {
    el.textContent = t("countingTabs");
    browser.tabs
      .query({})
      .then((tabs) => {
        const stats = summarize(tabs, Date.now());
        const doc = el.ownerDocument;
        const total = doc.createElement("p");
        total.textContent = t("openTabs", stats.total);
        const windows = stats.windows.map((count, index): [string, number] => [
          t("windowNumber", index + 1),
          count,
        ]);
        el.replaceChildren(
          total,
          ...list(doc, t("byDomain"), stats.domains),
          ...list(doc, t("byWindow"), windows),
          ...list(doc, t("byAge"), stats.ages),
        );
      })
      .catch(() => {
        el.textContent = t("countFailed");
      });
  },
};

export const tabStatistics: Feature = {
  id: "tab-statistics",
  get name() {
    return t("tabStatsName");
  },
  get description() {
    return t("tabStatsDescription");
  },
  category: "tabs",
  permissions: ["tabs"],
  popup: { section: tabStatsSection },
  // Nothing runs in the background: the numbers are counted when the popup opens.
  start() {},
  stop() {},
};
