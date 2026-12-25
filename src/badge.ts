import { reportError } from "./core/errors";
import { getSetting, setting } from "./core/settings";

/** Global switch. Off: the toolbar badge stays empty, claims are kept. */
export const badgeEnabled = setting("core.badgeEnabled", true, (v) => typeof v === "boolean");

interface Claim {
  id: string;
  text: string;
  color: string;
}

/** storage.session: survives a suspended background page, not a browser restart. */
const KEY = "badge.claims";
/** Firefox shows about four characters. */
const LENGTH = 4;

let queue: Promise<void> = Promise.resolve();

/** Each change reads, edits and writes the claims before the next one starts. */
function update(change: (claims: Claim[]) => Claim[]): Promise<void> {
  queue = queue
    .then(async () => {
      const stored = (await browser.storage.session.get(KEY))[KEY];
      const claims = change(Array.isArray(stored) ? (stored as Claim[]) : []);
      await browser.storage.session.set({ [KEY]: claims });
      // The most recent claim is drawn; the others wait underneath it.
      const top = claims[claims.length - 1];
      const shown = top && (await getSetting(badgeEnabled)) ? top : undefined;
      await browser.action.setBadgeText({ text: shown ? shown.text.slice(0, LENGTH) : "" });
      if (shown) await browser.action.setBadgeBackgroundColor({ color: shown.color });
    })
    .catch((error) => reportError("core", "show the badge", error));
  return queue;
}

/** Features claim in `start` and release in `stop`; a claim left behind would stay visible. */
export const claimBadge = (id: string, badge: { text: string; color: string }) =>
  update((claims) => [...claims.filter((claim) => claim.id !== id), { id, ...badge }]);

export const releaseBadge = (id: string) =>
  update((claims) => claims.filter((claim) => claim.id !== id));

/** Draws the top claim again, e.g. after a wake-up or a change of the switch. */
export const renderBadge = () => update((claims) => claims);
