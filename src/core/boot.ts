import type { Feature } from "./feature";
import { createRuntime } from "./runtime";
import { isStateKey, readEnabled } from "./state";

/** Wires the features to the browser. Call synchronously from the background script. */
export function boot(features: Feature[]) {
  const runtime = createRuntime(features);
  let queue = Promise.resolve();
  const refresh = () => {
    // In order, so that an older read never overrides a newer one.
    queue = queue
      .then(async () => runtime.apply(await readEnabled(features)))
      .catch((error) => console.error("Could not apply settings", error));
    return queue;
  };

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && Object.keys(changes).some(isStateKey)) refresh();
  });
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
