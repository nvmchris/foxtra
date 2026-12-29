import { clearAlarms } from "./alarms";
import { announceStop, unregisterScripts } from "./content-scripts";
import { reportError } from "./errors";
import type { Feature } from "./feature";
import { recordInstall } from "./lifecycle";
import { migrate, migrations } from "./migrations";
import { finishPending } from "./permissions";
import { createRuntime } from "./runtime";
import { migrationBackup } from "./snapshot";
import { isStateKey, readStatus } from "./state";
import { startSync } from "./sync";

/** Wires the features to the browser. Call synchronously from the background script. */
export function boot(features: Feature[]) {
  // storage.session outlives the background page, but not the browser.
  const RUNNING = "core.running";
  const running = new Set<string>();
  const save = () => browser.storage.session.set({ [RUNNING]: [...running] });
  // Firefox only wakes the page for listeners added while the script first runs. One
  // added later (its permission was just granted) needs a fresh start: this alarm
  // wakes the page again after it was suspended.
  const PRIME = "core:prime";
  browser.alarms.onAlarm.addListener(() => {});
  browser.alarms.clear(PRIME);
  const primeLater = () => browser.alarms.create(PRIME, { periodInMinutes: 1 });
  const remember = async (id: string, on: boolean) => {
    if (on) {
      running.add(id);
      return save();
    }
    const wasOn = running.delete(id);
    // Every disabled feature passes here on every wake-up: write only what changed.
    if (wasOn) await save();
    await clearAlarms(id);
    // Registrations outlive the background page, so clean up even if it never ran here.
    if ((await unregisterScripts(id)) || wasOn) await announceStop(id);
  };
  const runtime = createRuntime(features, remember, primeLater);
  // Settings get their current shape before any feature reads them.
  let queue: Promise<void> = migrate(migrations, migrationBackup(features))
    .catch((error) => reportError("core", "migrate settings", error))
    .then(() => browser.storage.session.get(RUNNING))
    .then((stored) => {
      for (const id of (stored[RUNNING] ?? []) as string[]) running.add(id);
      runtime.restore(running);
    })
    .catch((error) => reportError("core", "read the previous state", error));
  startSync(features, queue);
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
  browser.permissions.onAdded.addListener(() => {
    finishPending(features).catch((error) => reportError("core", "switch on after a grant", error));
  });
  browser.permissions.onRemoved.addListener(refresh);
  browser.runtime.onMessage.addListener(runtime.onMessage);
  browser.runtime.onInstalled.addListener((details) => {
    recordInstall(details).catch((error) => reportError("core", "record the install", error));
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
