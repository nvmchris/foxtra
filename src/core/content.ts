/** Content script side. */

/**
 * Runs `cleanup` once when the feature stops. Unregistering does not touch open tabs,
 * so a content script must remove what it added (elements, styles, listeners, timers).
 */
export function onFeatureStopped(featureId: string, cleanup: () => void) {
  const listener = (message: unknown) => {
    const { type, id } = (message ?? {}) as { type?: unknown; id?: unknown };
    if (type !== "core/stopped" || id !== featureId) return;
    browser.runtime.onMessage.removeListener(listener);
    cleanup();
  };
  browser.runtime.onMessage.addListener(listener);
}
