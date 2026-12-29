import type { Feature } from "../core/feature";
import { send } from "../core/messaging";
import { renderRows } from "../popup/rows";
import { t } from "../shared/i18n";
import { listGroups, requireTabGroups } from "../shared/tab-groups";
import { protectionState, splitByProtection } from "../shared/tab-protection";

declare module "../core/messaging" {
  interface Messages {
    "tab-groups-unload/unload": (data: { groupId: number }) => string;
  }
}

async function unload(groupId: number) {
  const tabs = (await browser.tabs.query({})).filter((t) => t.groupId === groupId);
  const state = await protectionState(tabs);
  const { allowed } = splitByProtection(tabs, "unload", "auto", state);
  // The shared guard holds locks only against closing; unloading skips them too.
  const ids = allowed.map((t) => t.id as number).filter((id) => !state.locked.has(id));
  if (ids.length) await browser.tabs.discard(ids);
  // Firefox may refuse a tab, so count what is unloaded now.
  const after = await browser.tabs.query({ discarded: true });
  const unloaded = after.filter((t) => ids.includes(t.id as number)).length;
  return t("groupUnloaded", unloaded, tabs.length - unloaded);
}

export const tabGroupsUnload: Feature = {
  id: "tab-groups-unload",
  get name() {
    return t("tabGroupsUnloadName");
  },
  get description() {
    return t("tabGroupsUnloadDescription");
  },
  category: "tabgroups",
  permissions: ["tabs", "tabGroups"],
  messages: {
    "tab-groups-unload/unload": ({ groupId }, sender) => {
      if (sender.tab) throw new Error("Only extension pages can unload a group");
      return unload(groupId);
    },
  },
  popup: {
    section: {
      get title() {
        return t("tabGroupsUnloadTitle");
      },
      render: (el) =>
        renderRows(
          el,
          async () =>
            (await listGroups()).map((g) => ({
              name: g.name,
              buttons: [
                {
                  get label() {
                    return t("unloadAction");
                  },
                  run: () => send("tab-groups-unload/unload", { groupId: g.id }),
                },
              ],
            })),
          t("noTabGroups"),
        ),
    },
  },
  start: requireTabGroups,
  stop: () => {},
};
