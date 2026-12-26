// Container names and colors for the tab sidebar. Reads only; panel.ts draws them.
import { on } from "../core/feature";

export interface ContainerInfo {
  name: string;
  color: string;
}

export type Containers = ReadonlyMap<string, ContainerInfo>;

type Identity = Pick<
  browser.contextualIdentities.ContextualIdentity,
  "cookieStoreId" | "name" | "colorCode"
>;

export function toContainers(identities: readonly Identity[]): Containers {
  return new Map(
    identities.map((identity) => [
      identity.cookieStoreId,
      { name: identity.name, color: identity.colorCode },
    ]),
  );
}

/**
 * Reports the containers now and again when they change. Firefox sends no event when
 * containers are switched off, so the panel also reads again when it gets focus.
 * A failed read, or no contextualIdentities namespace, reports no containers.
 */
export function watchContainers(onChange: (containers: Containers) => void): () => void {
  let live = true;
  const load = () => {
    Promise.resolve()
      .then(() => browser.contextualIdentities.query({}))
      .then(
        (identities) => live && onChange(toContainers(identities)),
        () => live && onChange(new Map()),
      );
  };
  const listeners = [
    on(() => browser.contextualIdentities.onUpdated, load),
    on(() => browser.contextualIdentities.onRemoved, load),
  ];
  const removers = listeners.map((listener) => listener.attach(listener.handler));
  window.addEventListener("focus", load);
  load();
  return () => {
    live = false;
    for (const remove of removers) remove?.();
    window.removeEventListener("focus", load);
  };
}
