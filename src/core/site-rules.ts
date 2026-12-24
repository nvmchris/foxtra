import { setting } from "./settings";

/** Domain (as returned by `normalizeDomain`) to rule. A rule covers all subdomains. */
export type SiteRules = Record<string, "allow" | "block">;

/** Turns user input or a URL into a host name, or nothing if it is not one. */
export function normalizeDomain(input: string): string | undefined {
  const text = input.trim().replace(/^\*\./, "");
  try {
    // URL lower-cases, converts to punycode, drops default ports and checks IPs.
    const url = new URL(text.includes("://") ? text : `http://${text}`);
    const host = url.hostname.replace(/\.$/, "");
    if (url.username || url.password || !host || host.includes("*")) return;
    if (host.split(".").includes("")) return;
    return host;
  } catch {
    return;
  }
}

/**
 * Whether a feature may act on this URL. The most specific rule wins; without one,
 * `fallback` decides (`false` turns the rules into an allow list).
 */
export function isAllowed(url: string, rules: SiteRules, fallback = true): boolean {
  const labels = normalizeDomain(url)?.split(".") ?? [];
  for (let i = 0; i < labels.length; i++) {
    const domain = labels.slice(i).join(".");
    if (Object.hasOwn(rules, domain)) return rules[domain] === "allow";
  }
  return fallback;
}

/** For validating stored rules. */
export const isSiteRules = (value: unknown): value is SiteRules =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.entries(value).every(
    ([domain, rule]) =>
      normalizeDomain(domain) === domain && (rule === "allow" || rule === "block"),
  );

/** The one definition of a feature's rules, for the feature itself and for the UI. */
export const siteRulesSetting = (featureId: string) =>
  setting<SiteRules>(`${featureId}.siteRules`, {}, isSiteRules);
