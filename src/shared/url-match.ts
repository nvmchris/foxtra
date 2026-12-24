import { normalizeDomain } from "../core/site-rules";

export type Matcher = (url: string | undefined) => boolean;

const MAX_LENGTH = 200;
// Only these characters, so a rule cannot hold a scheme, spaces or regex syntax.
const ALLOWED = "abcdefghijklmnopqrstuvwxyz0123456789.-_~*/?=&%+:";

/**
 * A rule is a domain (`example.com`, also matches its subdomains) or a URL pattern with `*`
 * (`*.example.com/docs/*`). Lower case, no scheme. Patterns use only `*`, never a regex.
 */
export function isValidRule(rule: unknown): rule is string {
  if (typeof rule !== "string" || rule.length === 0 || rule.length > MAX_LENGTH) return false;
  if (rule !== rule.trim().toLowerCase()) return false;
  if (!rule.includes("/")) return normalizeDomain(rule) === rule;
  return !rule.includes("://") && rule.split("").every((c) => ALLOWED.includes(c));
}

function parseHttp(url: string | undefined): URL | undefined {
  try {
    const parsed = new URL(url ?? "");
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** `*` matches any run of characters. Linear time: each piece is searched once, left to right. */
export function globMatch(pattern: string, text: string): boolean {
  if (!pattern.includes("*")) return text === pattern;
  const parts = pattern.split("*");
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (text.length < first.length + last.length) return false;
  if (!text.startsWith(first) || !text.endsWith(last)) return false;
  const end = text.length - last.length;
  let pos = first.length;
  for (const part of parts.slice(1, -1)) {
    const at = text.indexOf(part, pos);
    if (at < 0 || at + part.length > end) return false;
    pos = at + part.length;
  }
  return pos <= end;
}

/** Compiles a valid rule. Only http and https URLs can match; restricted pages never do. */
export function compileRule(rule: string): Matcher {
  if (!rule.includes("/")) {
    return (url) => {
      const host = parseHttp(url)?.hostname;
      return host !== undefined && (host === rule || host.endsWith(`.${rule}`));
    };
  }
  return (url) => {
    const parsed = parseHttp(url);
    return (
      parsed !== undefined &&
      globMatch(rule, `${parsed.hostname}${parsed.pathname}${parsed.search}`)
    );
  };
}

/** Index of the first rule that matches, or -1. Rule order decides. */
export function firstMatch(url: string | undefined, matchers: readonly Matcher[]): number {
  return matchers.findIndex((matches) => matches(url));
}
