import type { Feature } from "./feature";

/** One key per feature, so that two pages toggling at once cannot lose an update. */
const PREFIX = "enabled:";

export const setEnabled = (id: string, enabled: boolean) =>
  browser.storage.local.set({ [PREFIX + id]: enabled });

export async function readEnabled(features: Feature[]): Promise<Set<string>> {
  const stored = await browser.storage.local.get(features.map((f) => PREFIX + f.id));
  return new Set(features.filter((f) => stored[PREFIX + f.id] === true).map((f) => f.id));
}

export const isStateKey = (key: string) => key.startsWith(PREFIX);
