import type { PopupAction, PopupSection } from "../popup/actions";
import type { MessageHandlers } from "./messaging";
import type { Setting } from "./settings";

/** How the options page edits a setting. `label` is shown next to the control. */
export type Control =
  | { type: "switch"; label: string }
  | { type: "text"; label: string; pattern?: string }
  | { type: "number"; label: string; min?: number; max?: number }
  | { type: "select"; label: string; options: readonly string[] }
  | { type: "list"; label: string; pattern?: string };

/** Matches the `area:` labels of the issues; the value is the heading shown in the UI. */
export const categories = {
  tabs: "Tabs",
  tabgroups: "Tab groups",
  containers: "Containers",
  sessions: "Sessions",
  sidebar: "Sidebar",
  palette: "Command palette",
  reading: "Reading",
  appearance: "Appearance",
  forms: "Forms",
  media: "Media",
  pagetools: "Page tools",
  privacy: "Privacy",
  bookmarks: "Bookmarks",
  downloads: "Downloads",
  history: "History",
  search: "Search",
  newtab: "New tab",
  notes: "Notes",
} as const;

export interface Feature {
  /** Lower case, digits and dashes. Used in storage keys, so never change it. */
  id: string;
  name: string;
  description: string;
  category: keyof typeof categories;
  /** Optional permissions, each also listed in `optional_permissions` of the manifest. */
  permissions?: browser._manifest.OptionalPermission[];
  /** Host permissions as match patterns, covered by `optional_host_permissions`. */
  origins?: string[];
  /**
   * This feature checks its site rules, stored as the setting `<id>.siteRules`
   * (default `{}`, validated with `isSiteRules`). Only then does the UI offer them.
   */
  siteRules?: true;
  /** Settings the options page edits, each with the control that edits it. */
  settings?: { setting: Setting<unknown>; control: Control }[];
  /** Ids of features that cannot be on at the same time as this one. */
  conflicts?: string[];
  /** Browser event listeners. The core adds and removes them; see `on`. */
  listeners?: Listener[];
  /** Answers to messages sent with `send` while the feature runs. */
  messages?: MessageHandlers;
  /** What the toolbar popup shows for this feature while it runs. */
  popup?: { actions?: PopupAction[]; section?: PopupSection };
  /** Runs again after every wake-up of the background page, so it must be idempotent. */
  start(): void | Promise<void>;
  /** Undoes what `start` did: timers, injected styles and so on. */
  stop(): void | Promise<void>;
}

// biome-ignore lint/suspicious/noExplicitAny: every browser event has its own signature.
export type Handler = (...args: any[]) => unknown;

export interface Listener {
  handler: Handler;
  /** Adds `wrapped` to the event and returns a remover, or nothing if the API is not granted. */
  attach(wrapped: Handler): (() => void) | undefined;
}

interface BrowserEvent<H> {
  addListener(listener: H, ...extra: never[]): void;
  removeListener(listener: H): void;
}

/**
 * Declares a browser event listener, e.g. `on(() => browser.tabs.onCreated, (tab) => {})`.
 * `extra` is passed to `addListener` (filters and the like).
 */
export function on<H extends Handler>(
  event: () => BrowserEvent<H> | undefined,
  handler: H,
  ...extra: unknown[]
): Listener {
  return {
    handler,
    attach(wrapped) {
      let target: BrowserEvent<H> | undefined;
      try {
        target = event();
      } catch {
        return; // The namespace is missing until its permission is granted.
      }
      if (!target) return;
      target.addListener(wrapped as H, ...(extra as never[]));
      return () => target.removeListener(wrapped as H);
    },
  };
}
