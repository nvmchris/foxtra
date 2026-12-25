import { announceStop, unregisterScripts } from "./content-scripts";
import { reportError } from "./errors";
import type { Feature } from "./feature";
import { createRuntime } from "./runtime";
import { isStateKey, readStatus } from "./state";

/** Wires the features to the browser. Call synchronously from the background script. */
export function boot(features: Feature[]) {
  // storage.session outlives the background page, but not the browser.
  const RUNNING = "core.running";
  const running = new Set<string>();
  const save = () => browser.storage.session.set({ [RUNNING]: [...running] });
  const runtime = createRuntime(features, async (id, on) => {
    if (on) {
      running.add(id);
      return save();
    }
    const wasOn = running.delete(id);
    await save();
    // Registrations outlive the background page, so clean up even if it never ran here.
    if ((await unregisterScripts(id)) || wasOn) await announceStop(id);
  });
  let queue: Promise<void> = browser.storage.session
    .get(RUNNING)
    .then((stored) => {
      for (const id of (stored[RUNNING] ?? []) as string[]) running.add(id);
      runtime.restore(running);
    })
    .catch((error) => reportError("core", "read the previous state", error));
  const refresh = () => {
    // In order, so that an older read never overrides a newer one.
    queue = queue
      .then(async () => {
        const status = await readStatus(features);
        runtime.apply(new Set(status.filter((s) => s.active).map((s) => s.id)));
      })
      .catch((error) => {
        reportError("core", "apply settings", error);
        runtime.giveUp();
      });
    return queue;
  };

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && Object.keys(changes).some(isStateKey)) refresh();
  });
  browser.permissions.onAdded.addListener(refresh);
  browser.permissions.onRemoved.addListener(refresh);
  browser.runtime.onMessage.addListener(runtime.onMessage);
  // Without this listener Firefox would not load the event page at browser start.
  browser.runtime.onStartup.addListener(() => {});
  refresh();

  return {
    ...runtime,
    /** Resolves when the stored state is fully applied. */
    async settled() {
      await queue;
      await runtime.settled();
    },
  };
}
