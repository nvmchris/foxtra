import { reportError } from "../core/errors";
import type { Feature } from "../core/feature";
import {
  isStateKey,
  readSafeMode,
  readStatus,
  setSafeMode,
} from "../core/state";
import { t } from "../shared/i18n";
import type { PopupAction } from "./actions";

const SAFE_MODE = "safe-mode";
const GROUP = "actions";

export interface MenuItem {
  id: string;
  title: string;
  parentId?: string;
  type?: "checkbox";
  checked?: boolean;
}

interface Found {
  id: string;
  action: PopupAction;
}

/** The actions of the running features, each with the id of its menu item. */
function runningActions(
  features: Feature[],
  running: ReadonlySet<string>,
): Found[] {
  return features
    .filter((feature) => running.has(feature.id))
    .flatMap((feature) =>
      (feature.popup?.actions ?? []).map((action) => ({
        id: `action:${feature.id}/${action.id}`,
        action,
      })),
    );
}

/** Removes only the items of this module: `menus.removeAll` would take those of features too. */
async function removeOwnItems(features: Feature[]) {
  // From all features, not the running ones: the menu outlives the background page.
  const all = runningActions(features, new Set(features.map((f) => f.id)));
  const ids = [SAFE_MODE, GROUP, ...all.map((found) => found.id)];
  // Rejects for an item that is not there.
  await Promise.all(ids.map((id) => browser.menus.remove(id).catch(() => {})));
}

/** Groups the actions in a submenu when they would not fit at the top level. */
export function menuItems(
  found: Found[],
  safeMode: boolean,
  limit: number,
): MenuItem[] {
  const pause: MenuItem = {
    id: SAFE_MODE,
    title: t("pauseAll"),
    type: "checkbox",
    checked: safeMode,
  };
  const items = found.map(({ id, action }) => ({ id, title: action.label }));
  if (items.length + 1 <= limit) return [...items, pause];
  return [
    { id: GROUP, title: t("extensionName") },
    ...items.map((item) => ({ ...item, parentId: GROUP })),
    pause,
  ];
}

let queue: Promise<void> = Promise.resolve();

/** Rebuilds the toolbar menu from the running features. Calls are queued, so no two overlap. */
export function syncActionMenu(features: Feature[]): Promise<void> {
  queue = queue
    .then(async () => {
      const statuses = await readStatus(features);
      const running = new Set(
        statuses.filter((s) => s.active).map((s) => s.id),
      );
      const items = menuItems(
        runningActions(features, running),
        await readSafeMode(),
        browser.menus.ACTION_MENU_TOP_LEVEL_LIMIT,
      );
      // Removing first means that neither an update nor a restart can leave duplicates.
      await removeOwnItems(features);
      for (const item of items)
        browser.menus.create({ ...item, contexts: ["action"] });
    })
    .catch((error) => reportError("core", "build the toolbar menu", error));
  return queue;
}

export async function onActionMenuClick(
  features: Feature[],
  menuItemId: string,
) {
  if (menuItemId === SAFE_MODE) return setSafeMode(!(await readSafeMode()));
  const statuses = await readStatus(features);
  const running = new Set(statuses.filter((s) => s.active).map((s) => s.id));
  const found = runningActions(features, running).find(
    (f) => f.id === menuItemId,
  );
  if (!found) return;
  const check = await found.action.available?.();
  if (check && !check.ok) return;
  await found.action.run();
}

/**
 * Call at the top level of the background script, synchronously, so that the listeners
 * are in place when Firefox wakes the page. Rebuilds the menu on every start.
 */
export function startActionMenu(features: Feature[]) {
  browser.menus.onClicked.addListener((info) => {
    onActionMenuClick(features, String(info.menuItemId)).catch((error) =>
      reportError("core", "run a menu entry", error),
    );
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && Object.keys(changes).some(isStateKey))
      syncActionMenu(features);
  });
  const sync = () => {
    syncActionMenu(features);
  };
  browser.permissions.onAdded.addListener(sync);
  browser.permissions.onRemoved.addListener(sync);
  sync();
}
