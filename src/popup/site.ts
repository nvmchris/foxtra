import { isAllowed, normalizeDomain, type SiteRules } from "../core/site-rules";

export type SiteInfo = { kind: "site"; domain: string } | { kind: "restricted"; reason: string };

// The pref extensions.webextensions.restrictedDomains of Firefox 140, matched exactly.
const RESTRICTED_HOSTS = new Set([
  "accounts-static.cdn.mozilla.net",
  "accounts.firefox.com",
  "addons.cdn.mozilla.net",
  "addons.mozilla.org",
  "api.accounts.firefox.com",
  "content.cdn.mozilla.net",
  "discovery.addons.mozilla.org",
  "install.mozilla.org",
  "oauth.accounts.firefox.com",
  "profile.accounts.firefox.com",
  "support.mozilla.org",
  "sync.services.mozilla.com",
]);

export function siteOf(url: string | undefined): SiteInfo {
  if (!url) {
    return {
      kind: "restricted",
      reason: "Firefox does not show extensions the address of this page.",
    };
  }
  let protocol: string;
  try {
    protocol = new URL(url).protocol;
  } catch {
    return { kind: "restricted", reason: "This page has no web address." };
  }
  if (protocol !== "http:" && protocol !== "https:") {
    return { kind: "restricted", reason: "Browser pages cannot be changed by extensions." };
  }
  const domain = normalizeDomain(url);
  if (!domain) return { kind: "restricted", reason: "This page has no web address." };
  if (RESTRICTED_HOSTS.has(domain)) {
    return { kind: "restricted", reason: "Firefox does not let extensions run on this site." };
  }
  return { kind: "site", domain };
}

/** Stores a rule only if the parent domains do not already give the wanted result. */
export function withRule(rules: SiteRules, domain: string, allowed: boolean): SiteRules {
  const { [domain]: _, ...rest } = rules;
  if (isAllowed(domain, rest) === allowed) return rest;
  return { ...rest, [domain]: allowed ? "allow" : "block" };
}
