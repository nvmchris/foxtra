const KEY = "core.install";

/** The latest install or update, for onboarding and "what is new" pages. */
export interface Install {
  kind: "install" | "update";
  version: string;
  previousVersion?: string;
}

/**
 * For `runtime.onInstalled`. Writes only its own key: defaults are applied when
 * settings are read, so an install or update never overwrites what the user chose.
 */
export async function recordInstall(details: { reason: string; previousVersion?: string }) {
  const { version } = browser.runtime.getManifest();
  const { reason, previousVersion } = details;
  // "update" with the same version is only a reload; "browser_update" is not ours.
  const kind =
    reason === "install"
      ? "install"
      : reason === "update" && previousVersion !== version
        ? "update"
        : undefined;
  if (!kind) return;
  const install: Install = { kind, version, previousVersion };
  await browser.storage.local.set({ [KEY]: install });
}

export async function readInstall(): Promise<Install | undefined> {
  return (await browser.storage.local.get(KEY))[KEY] as Install | undefined;
}
