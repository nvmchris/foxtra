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

let queue = Promise.resolve();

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
  queue = queue
    .then(async () => {
      const entries = await readErrors();
      await browser.storage.local.set({ [KEY]: [...entries, entry].slice(-LIMIT) });
    })
    .catch((failure) => console.error("Could not save the error log", failure));
  return queue;
}

/** Oldest first. */
export async function readErrors(): Promise<ErrorEntry[]> {
  const { [KEY]: entries } = await browser.storage.local.get(KEY);
  return Array.isArray(entries) ? entries : [];
}

/** Queued behind pending writes, which would otherwise bring the entries back. */
export function clearErrors() {
  const done = queue.then(() => browser.storage.local.remove(KEY));
  queue = done.catch(() => {});
  return done;
}
