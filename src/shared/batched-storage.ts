/**
 * Read-modify-write on one storage key that collapses bursts into few writes, without timers:
 * a change writes at once, and the changes that arrive while that is under way share the next
 * write. Nothing is held back, so a suspended page loses no more than a write in progress.
 */
export function batchedStorage<T>(
  area: "local" | "session",
  key: string,
  /** Turns what is stored, possibly nothing, into the state that changes edit in place. */
  parse: (stored: unknown) => T,
  serialize: (state: T) => unknown = (state) => state,
) {
  interface Waiting {
    change: (state: T) => unknown;
    resolve: (result: unknown) => void;
    reject: (error: unknown) => void;
  }

  let tail: Promise<unknown> = Promise.resolve();
  /** The changes of the next write, while it can still be joined. */
  let open: Waiting[] | undefined;

  async function flush(batch: Waiting[]) {
    try {
      const stored = (await browser.storage[area].get(key))[key];
      const before = JSON.stringify(stored);
      const state = parse(stored);
      const applied: (() => void)[] = [];
      for (const { change, resolve, reject } of batch) {
        try {
          const result = await change(state);
          applied.push(() => resolve(result));
        } catch (error) {
          reject(error);
        }
      }
      const next = serialize(state);
      if (applied.length && JSON.stringify(next) !== before) {
        await browser.storage[area].set({ [key]: next });
      }
      // Also those that changed nothing: they may rely on an earlier change of the batch.
      for (const done of applied) done();
    } catch (error) {
      for (const { reject } of batch) reject(error);
    }
  }

  return {
    /**
     * Resolves with the result of `change` once the state is stored. A change that can throw
     * must do so before it edits the state: the edits of the others are still written.
     */
    update<R>(change: (state: T) => R | Promise<R>): Promise<R> {
      return new Promise<R>((resolve, reject) => {
        if (!open) {
          const batch: Waiting[] = [];
          open = batch;
          tail = tail.then(() => {
            if (open === batch) open = undefined;
            return flush(batch);
          });
        }
        open.push({ change, resolve: resolve as (result: unknown) => void, reject });
      });
    },
    /** Resolves when the changes made so far are stored or have failed. */
    settled: (): Promise<unknown> => tail,
    /** Removes the key after the pending writes, which would otherwise bring it back. */
    remove(): Promise<void> {
      open = undefined;
      const run = tail.then(() => browser.storage[area].remove(key));
      tail = run.catch(() => {});
      return run;
    },
  };
}
