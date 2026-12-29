import type { Feature } from "../core/feature";
import { needsOf } from "../core/permissions";
import { type MessageKey, t } from "../shared/i18n";

export interface Explanation {
  /** Plain name shown in the list. */
  title: string;
  /** What the permission lets Foxtra do, in plain words. */
  explanation: string;
}

/** Every optional permission Foxtra plans to use. A new one must be added here: the type forces it. */
export type PlannedPermission =
  | "tabs"
  | "tabGroups"
  | "sessions"
  | "cookies"
  | "menus.overrideContext"
  | "notifications"
  | "scripting";

const explanations: Record<PlannedPermission, [title: MessageKey, explanation: MessageKey]> = {
  tabs: ["permissionTabsTitle", "permissionTabsText"],
  tabGroups: ["permissionTabGroupsTitle", "permissionTabGroupsText"],
  sessions: ["permissionSessionsTitle", "permissionSessionsText"],
  cookies: ["permissionCookiesTitle", "permissionCookiesText"],
  "menus.overrideContext": ["permissionMenusTitle", "permissionMenusText"],
  notifications: ["permissionNotificationsTitle", "permissionNotificationsText"],
  scripting: ["permissionScriptingTitle", "permissionScriptingText"],
};

/** Host access is explained for any pattern, so a new site needs no entry here. */
export function explainHost(pattern: string): Explanation {
  if (pattern === "<all_urls>") {
    return { title: t("permissionAllSitesTitle"), explanation: t("permissionAllSitesText") };
  }
  return {
    title: t("permissionSiteTitle", pattern),
    explanation: t("permissionSiteText", pattern),
  };
}

/** The explanation for a permission or host pattern, or undefined if there is none. */
export function explainPermission(key: string): Explanation | undefined {
  if (!Object.hasOwn(explanations, key)) return undefined;
  const [title, explanation] = explanations[key as PlannedPermission];
  return { title: t(title), explanation: t(explanation) };
}

/** Permissions of a feature that have no explanation yet. Empty means the feature is complete. */
export function missingExplanations(feature: Feature): string[] {
  return needsOf(feature).permissions.filter((p) => !explainPermission(p));
}
