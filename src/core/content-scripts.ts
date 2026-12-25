/** Background side. Needs `permissions: ["scripting"]` and `origins` on the feature. */
export type ContentScript = Omit<browser.scripting.RegisteredContentScript, "id"> & {
  name: string;
};

async function registeredIds(featureId: string): Promise<string[]> {
  if (!browser.scripting) return [];
  const scripts = await browser.scripting.getRegisteredContentScripts();
  return scripts.map((s) => s.id).filter((id) => id.startsWith(`${featureId}:`));
}

/**
 * Makes exactly these the feature's registered scripts, so it is safe to call on every
 * `start`. Only pages loaded afterwards get them. The core removes them on stop.
 */
export async function registerScripts(featureId: string, scripts: ContentScript[]) {
  const before = await registeredIds(featureId);
  const after = scripts.map(({ name, ...script }) => ({ ...script, id: `${featureId}:${name}` }));
  const stale = before.filter((id) => !after.some((s) => s.id === id));
  if (stale.length) await browser.scripting.unregisterContentScripts({ ids: stale });
  const known = after.filter((s) => before.includes(s.id));
  if (known.length) await browser.scripting.updateContentScripts(known);
  const added = after.filter((s) => !before.includes(s.id));
  if (added.length) await browser.scripting.registerContentScripts(added);
}

/** Returns how many were removed. */
export async function unregisterScripts(featureId: string): Promise<number> {
  const ids = await registeredIds(featureId);
  if (ids.length) await browser.scripting.unregisterContentScripts({ ids });
  return ids.length;
}

/** Tells scripts that are already running in open tabs to undo their changes. */
export async function announceStop(featureId: string) {
  const tabs = await browser.tabs.query({});
  await Promise.allSettled(
    tabs.map((tab) =>
      browser.tabs.sendMessage(tab.id as number, { type: "core/stopped", id: featureId }),
    ),
  );
}
