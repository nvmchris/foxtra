import { type ErrorEntry, readErrors } from "../core/errors";
import type { Feature } from "../core/feature";
import { type FeatureStatus, readSafeMode, readStatus } from "../core/state";

const MESSAGE_LIMIT = 80;
const ALL_SITES = new Set(["<all_urls>", "*://*/*"]);

export interface Report {
  extension: string;
  firefox: string;
  platform: { os: string; arch: string };
  safeMode: boolean;
  permissions: string[];
  /** Granted host access: "all sites", or how many site patterns are granted. */
  hosts: "all sites" | number;
  features: { id: string; name: string; running: boolean }[];
  errors: { time: number; feature: string; error: string; message: string }[];
}

export interface ReportInput {
  extension: string;
  userAgent: string;
  platform: { os: string; arch: string };
  safeMode: boolean;
  permissions: string[];
  origins: string[];
  features: Feature[];
  statuses: FeatureStatus[];
  errors: ErrorEntry[];
}

/** Replaces anything that looks like a URL, host name, email address or path. */
export function redact(text: string): string {
  return text
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S*/gi, "<url>")
    .replace(/\bwww\.\S*/gi, "<url>")
    .replace(/\S+@\S+/g, "<email>")
    .replace(/(^|[\s"'(])\/\S*/g, "$1<path>")
    .replace(/\b[a-z0-9-]+(\.[a-z0-9-]+)+\b/gi, "<host>");
}

/**
 * Core messages are fixed texts from our code. One that redact() would change came from
 * somewhere else, so the whole entry is dropped rather than shown in part.
 */
function messageOf(action: string): string | undefined {
  return redact(action) === action ? action.slice(0, MESSAGE_LIMIT) : undefined;
}

/** Only fields from this allowlist are kept; everything else in the input is ignored. */
export function buildReport(input: ReportInput): Report {
  const known = new Set([...input.features.map((f) => f.id), "core"]);
  const statusById = new Map(input.statuses.map((s) => [s.id, s]));
  return {
    extension: input.extension,
    firefox: input.userAgent.match(/Firefox\/(\d+)/)?.[1] ?? "unknown",
    platform: { os: input.platform.os, arch: input.platform.arch },
    safeMode: input.safeMode,
    permissions: input.permissions.filter((p) => /^[A-Za-z.]{1,40}$/.test(p)).sort(),
    hosts: input.origins.some((o) => ALL_SITES.has(o)) ? "all sites" : input.origins.length,
    features: input.features.flatMap((feature) => {
      const status = statusById.get(feature.id);
      return status?.enabled
        ? [{ id: feature.id, name: feature.name, running: status.active }]
        : [];
    }),
    errors: input.errors.flatMap((entry) => {
      const message = messageOf(entry.action);
      if (message === undefined) return [];
      return [
        {
          time: entry.time,
          feature: known.has(entry.feature) ? entry.feature : "other",
          error: /^[A-Za-z]{1,40}$/.test(entry.name) ? entry.name : "Error",
          message,
        },
      ];
    }),
  };
}

/** Reads the current state. Each read goes through the core helpers; no page data is touched. */
export async function readReport(features: Feature[]): Promise<Report> {
  const [statuses, safeMode, errors, granted, platform] = await Promise.all([
    readStatus(features),
    readSafeMode(),
    readErrors(),
    browser.permissions.getAll(),
    browser.runtime.getPlatformInfo(),
  ]);
  return buildReport({
    extension: browser.runtime.getManifest().version,
    userAgent: navigator.userAgent,
    platform,
    safeMode,
    permissions: granted.permissions ?? [],
    origins: granted.origins ?? [],
    features,
    statuses,
    errors,
  });
}

/** The exact text that is shown and copied. */
export const reportText = (report: Report) => JSON.stringify(report, null, 2);
