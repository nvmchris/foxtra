import { reportError } from "../core/errors";
import { type Feature, on } from "../core/feature";
import { getSetting, onSetting, setting } from "../core/settings";
import { normalizeDomain } from "../core/site-rules";
import { t } from "../shared/i18n";

const ID = "tab-mute-rules";
const mutedSites = setting<string[]>(
  `${ID}.sites`,
  [],
  (v) => Array.isArray(v) && v.every((s) => typeof s === "string" && normalizeDomain(s) === s),
);

/** The listed site that covers this URL, subdomains included. */
async function siteOf(url: string) {
  const host = normalizeDomain(url);
  return (await getSetting(mutedSites)).find((site) => host === site || host?.endsWith(`.${site}`));
}

/** storage.session: tabs this feature muted, and the site where the user unmuted a tab. */
const STATE = `${ID}.state`;
interface State {
  muted: number[];
  unmutedOn: Record<number, string>;
}
const read = async (): Promise<State | undefined> =>
  (await browser.storage.session.get(STATE))[STATE] as State | undefined;

// One change at a time: events overlap.
let queue: Promise<unknown> = Promise.resolve();
function change(task: (state: State) => unknown) {
  const run = queue.then(async () => {
    const state = (await read()) ?? { muted: [], unmutedOn: {} };
    await task(state);
    await browser.storage.session.set({ [STATE]: state });
  });
  queue = run.catch(() => {});
  return run;
}

/** Mutes a tab of a listed site, and unmutes one of ours that left such a site. */
const apply = (tabId: number) =>
  change(async (state) => {
    const tab = await browser.tabs.get(tabId).catch(() => undefined);
    if (!tab?.url || tab.incognito) return;
    const site = await siteOf(tab.url);
    const ours = state.muted.includes(tabId) && tab.mutedInfo?.reason === "extension";
    if (site) {
      if (tab.mutedInfo?.muted || state.unmutedOn[tabId] === site) return;
      await browser.tabs.update(tabId, { muted: true });
      state.muted = [...new Set([...state.muted, tabId])];
    } else if (ours && tab.mutedInfo?.muted) {
      await browser.tabs.update(tabId, { muted: false });
      state.muted = state.muted.filter((id) => id !== tabId);
    }
  });

async function applyAll() {
  for (const tab of await browser.tabs.query({})) {
    if (tab.id !== undefined) await apply(tab.id);
  }
}

export const tabMuteRules: Feature = {
  id: ID,
  get name() {
    return t("tabMuteRulesName");
  },
  get description() {
    return t("tabMuteRulesDescription");
  },
  category: "tabs",
  permissions: ["tabs"],
  settings: [
    {
      setting: mutedSites,
      control: {
        type: "list",
        get label() {
          return t("tabMuteRulesSites");
        },
      },
    },
  ],
  listeners: [
    on(
      () => browser.tabs.onCreated,
      (tab: browser.tabs.Tab) => tab.id !== undefined && apply(tab.id),
    ),
    on(
      () => browser.tabs.onUpdated,
      (
        tabId: number,
        info: { url?: string; mutedInfo?: browser.tabs.MutedInfo },
        tab: browser.tabs.Tab,
      ) => {
        if (info.mutedInfo?.reason === "user" && !info.mutedInfo.muted) {
          return change(async (state) => {
            state.unmutedOn[tabId] = (await siteOf(tab.url ?? "")) ?? "";
          });
        }
        if (info.url !== undefined) return apply(tabId);
      },
    ),
    on(
      () => browser.tabs.onRemoved,
      (tabId: number) =>
        change((state) => {
          delete state.unmutedOn[tabId];
          state.muted = state.muted.filter((id) => id !== tabId);
        }),
    ),
    onSetting(mutedSites, applyAll),
  ],
  // Open tabs are swept once per browser session: a sweep on every wake-up could mute a tab
  // whose unmuting woke the page. Not awaited: many tabs take long.
  start: async () => {
    if (await read()) return;
    await change(() => {});
    applyAll().catch((error) => reportError(ID, "mute tabs", error));
  },
  stop: async () => {
    await queue;
    for (const tabId of (await read())?.muted ?? []) {
      const tab = await browser.tabs.get(tabId).catch(() => undefined);
      // Only what is still muted by us: the user's own muting stays.
      if (tab?.mutedInfo?.muted && tab.mutedInfo.reason === "extension") {
        await browser.tabs.update(tabId, { muted: false }).catch(() => {});
      }
    }
    await browser.storage.session.remove(STATE);
  },
};
