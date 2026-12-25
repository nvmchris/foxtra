import { reportError } from "./errors";
import type { Feature, Handler, Listener } from "./feature";
import type { Envelope } from "./messaging";

/** `start` and `stop` have to settle within this; long work must not be awaited there. */
const TIMEOUT = 10_000;

/** A promise that never settles must not block a feature's queue for good. */
function deadline(work: void | Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    const error = Object.assign(new Error("Timed out"), { name: "TimeoutError" });
    timer = setTimeout(() => reject(error), TIMEOUT);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

interface Slot {
  feature: Feature;
  /** Unknown until the first `apply`. */
  running?: boolean;
  /** Was running before the background page was suspended. */
  wasRunning?: boolean;
  /** Start and stop calls of one feature run one after another. */
  queue: Promise<void>;
  pending: number;
  detach: Map<Listener, () => void>;
  /** Added while the script first ran. Only these can wake the background page. */
  atStartup?: Set<Listener>;
}

/**
 * Must be created synchronously at the top level of the background script: it adds
 * every feature's listeners right away, so events that woke the page are not lost.
 */
export function createRuntime(
  features: Feature[],
  remember: (id: string, running: boolean) => unknown = () => {},
  addedLate: () => unknown = () => {},
) {
  let wanted: ReadonlySet<string> = new Set();
  let markReady = () => {};
  const ready = new Promise<void>((resolve) => {
    markReady = resolve;
  });
  const slots: Slot[] = features.map((feature) => ({
    feature,
    queue: Promise.resolve(),
    pending: 0,
    detach: new Map(),
  }));

  function report(slot: Slot, action: string, error: unknown) {
    reportError(slot.feature.id, action, error);
  }

  /** Calls `run` once the feature has settled; synchronously if it already has. */
  function whenSettled<T>(slot: Slot, run: () => T): T | Promise<T> {
    // Stays synchronous once settled, so that a user gesture is not lost.
    return slot.running !== undefined && !slot.pending
      ? run()
      : ready.then(() => slot.queue).then(run);
  }

  function gate(slot: Slot, handler: Handler): Handler {
    const run = (args: unknown[]) => {
      if (!slot.running) return;
      try {
        const result = handler(...args);
        if (!(result instanceof Promise)) return result;
        return result.catch((error) => report(slot, "handle an event", error));
      } catch (error) {
        report(slot, "handle an event", error);
      }
    };
    return (...args) => whenSettled(slot, () => run(args));
  }

  async function dispatch(message: unknown, sender: browser.runtime.MessageSender) {
    const { type, data } = (message ?? {}) as { type?: unknown; data?: unknown };
    const slot = slots.find(
      (s) => typeof type === "string" && Object.hasOwn(s.feature.messages ?? {}, type),
    );
    if (!slot) throw new Error(`Unknown message: ${String(type)}`);
    return whenSettled(slot, () => {
      if (!slot.running) throw new Error(`Feature "${slot.feature.id}" is off`);
      const handlers = slot.feature.messages as Record<string, Handler>;
      const failed = (error: unknown) => {
        report(slot, "answer a message", error);
        throw error;
      };
      try {
        const reply = handlers[type as string]?.(data, sender);
        return reply instanceof Promise ? reply.catch(failed) : reply;
      } catch (error) {
        return failed(error);
      }
    });
  }

  function attach(slot: Slot) {
    for (const listener of slot.feature.listeners ?? []) {
      if (slot.detach.has(listener)) continue;
      const remove = listener.attach(gate(slot, listener.handler));
      if (remove) slot.detach.set(listener, remove);
    }
  }

  async function stop(slot: Slot) {
    try {
      await deadline(slot.feature.stop());
    } catch (error) {
      report(slot, "stop", error);
    }
  }

  function detach(slot: Slot) {
    for (const remove of slot.detach.values()) {
      try {
        remove();
      } catch (error) {
        report(slot, "remove a listener", error);
      }
    }
    slot.detach.clear();
  }

  async function transition(slot: Slot) {
    // Read here, not when queued: only the latest wish counts.
    const want = wanted.has(slot.feature.id);
    if (want === slot.running) return;
    if (want) {
      await remember(slot.feature.id, true); // Before start: a partial start counts too.
      let started: Promise<void> | undefined;
      try {
        attach(slot);
        if ([...slot.detach.keys()].some((l) => !slot.atStartup?.has(l))) await addedLate();
        started = Promise.resolve(slot.feature.start());
        await deadline(started);
        slot.running = true;
        return;
      } catch (error) {
        report(slot, "start", error);
        await stop(slot); // Clean up a half-finished start.
        // If it was only slow, undo what it still does, unless it is running again by then.
        // Queued, so that it cannot run into a later start.
        started?.then(
          () => {
            slot.queue = slot.queue
              .then(async () => {
                if (slot.running) return;
                await stop(slot);
                await remember(slot.feature.id, false); // Scripts and alarms it added.
              })
              .catch((error) => report(slot, "clean up", error));
          },
          () => {},
        );
      }
    } else if (slot.running || slot.wasRunning) {
      // Also after a wake-up: what `start` did to tabs or menus may still be there.
      slot.running = false;
      await stop(slot);
    }
    slot.running = false;
    slot.wasRunning = false;
    detach(slot);
    await remember(slot.feature.id, false);
  }

  for (const slot of slots) {
    try {
      attach(slot);
    } catch {
      // May only lack a permission. `transition` tries again and reports it.
    }
    slot.atStartup = new Set(slot.detach.keys());
  }

  return {
    /** For `runtime.onMessage`. Always answers, so that errors reach the sender. */
    async onMessage(message: unknown, sender: browser.runtime.MessageSender): Promise<Envelope> {
      try {
        return { ok: true, value: await dispatch(message, sender) };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    },
    /** Tells which features ran before a suspension. Call before the first `apply`. */
    restore(ids: ReadonlySet<string>) {
      for (const slot of slots) slot.wasRunning = ids.has(slot.feature.id);
    },
    /** Starts and stops features until exactly the given ids run. */
    apply(ids: ReadonlySet<string>) {
      wanted = ids;
      for (const slot of slots) {
        if (!slot.pending && slot.running === wanted.has(slot.feature.id)) continue;
        slot.pending++;
        slot.queue = slot.queue
          .then(() => transition(slot))
          .catch((error) => report(slot, "switch", error))
          .finally(() => {
            slot.pending--;
          });
      }
      markReady();
    },
    /** Lets events and messages through if the stored state cannot be read. */
    giveUp: () => markReady(),
    /** Resolves when every queued start and stop has finished. */
    async settled() {
      await ready;
      await Promise.all(slots.map((slot) => slot.queue));
    },
    isRunning: (id: string) => slots.some((slot) => slot.feature.id === id && slot.running),
  };
}
