// The tab groups of one window for the sidebar. The browser holds their state; panel.ts draws them.
import { on } from "../core/feature";
import type { Groups } from "./model";

/**
 * Reports the groups of the window now and again on every change, collapsing included.
 * A failed read, or no tabGroups namespace, reports no groups.
 */
export function watchGroups(windowId: number, onChange: (groups: Groups) => void): () => void {
  let live = true;
  const load = () => {
    Promise.resolve()
      .then(() => browser.tabGroups.query({ windowId }))
      .then(
        (groups) => live && onChange(new Map(groups.map((group) => [group.id, group]))),
        () => live && onChange(new Map()),
      );
  };
  const listeners = [
    on(() => browser.tabGroups.onCreated, load),
    on(() => browser.tabGroups.onUpdated, load),
    on(() => browser.tabGroups.onRemoved, load),
    on(() => browser.tabGroups.onMoved, load),
  ];
  const removers = listeners.map((listener) => listener.attach(listener.handler));
  load();
  return () => {
    live = false;
    for (const remove of removers) remove?.();
  };
}
