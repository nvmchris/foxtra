import type { Feature } from "../core/feature";
import { needsOf } from "../core/permissions";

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

const explanations: Record<PlannedPermission, Explanation> = {
  tabs: {
    title: "Read tab titles and addresses",
    explanation:
      "Lets Foxtra see the title and address of your tabs, for example to group them by site.",
  },
  tabGroups: {
    title: "Manage tab groups",
    explanation: "Lets Foxtra create, name and colour tab groups.",
  },
  sessions: {
    title: "Recently closed tabs",
    explanation: "Lets Foxtra list and reopen tabs and windows you closed recently.",
  },
  cookies: {
    title: "Container tabs",
    explanation:
      "Lets Foxtra reopen a closed tab in the container it was in. Foxtra does not read website cookies.",
  },
  "menus.overrideContext": {
    title: "Menus for tabs",
    explanation: "Lets Foxtra add its own entries to the right-click menu of tabs and bookmarks.",
  },
  notifications: {
    title: "Show notifications",
    explanation:
      "Lets Foxtra show a short message on screen, for example when a feature needs your attention.",
  },
  scripting: {
    title: "Run scripts on pages",
    explanation: "Lets Foxtra add small scripts to web pages it is allowed to work on.",
  },
};

/** Host access is explained for any pattern, so a new site needs no entry here. */
export function explainHost(pattern: string): Explanation {
  const where = pattern === "<all_urls>" ? "all websites" : `pages that match ${pattern}`;
  return {
    title: pattern === "<all_urls>" ? "Access to all websites" : `Access to ${pattern}`,
    explanation: `Lets Foxtra read and change ${where}.`,
  };
}

/** The explanation for a permission or host pattern, or undefined if there is none. */
export function explainPermission(key: string): Explanation | undefined {
  return Object.hasOwn(explanations, key) ? explanations[key as PlannedPermission] : undefined;
}

/** Permissions of a feature that have no explanation yet. Empty means the feature is complete. */
export function missingExplanations(feature: Feature): string[] {
  return needsOf(feature).permissions.filter((p) => !explainPermission(p));
}
