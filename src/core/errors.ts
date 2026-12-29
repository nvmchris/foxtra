import { batchedStorage } from "../shared/batched-storage";

const KEY = "core.errors";
const LIMIT = 50;

export interface ErrorEntry {
  /** Feature id, or "core". */
  feature: string;
  time: number;
  /** Error class only: messages and stacks can quote page content or URLs. */
  name: string;
  action: string;
}

const parse = (stored: unknown): ErrorEntry[] => (Array.isArray(stored) ? stored : []);
// Many failures at once, e.g. one per tab, share a write.
const log = batchedStorage("local", KEY, parse, (entries) => entries.slice(-LIMIT));

/**
 * Logs to the console and keeps a short entry in storage.local. `action` must be a
 * fixed text from your code, never anything taken from a page. Never rejects.
 */
export function reportError(feature: string, action: string, error: unknown): Promise<void> {
  console.error(`Feature "${feature}": ${action}`, error);
  const name = error instanceof Error ? error.name : "";
  const entry: ErrorEntry = {
    feature,
    time: Date.now(),
    name: /^[A-Za-z]{1,40}$/.test(name) ? name : "Error",
    action: action.replace(/\w+:\/\/\S+/g, "<url>").slice(0, 80),
  };
  return log
    .update((entries) => {
      entries.push(entry);
    })
    .catch((failure) => console.error("Could not save the error log", failure));
}

/** Oldest first. */
export async function readErrors(): Promise<ErrorEntry[]> {
  return parse((await browser.storage.local.get(KEY))[KEY]);
}

/** Queued behind pending writes, which would otherwise bring the entries back. */
export const clearErrors = () => log.remove();
