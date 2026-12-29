import { reportError } from "../core/errors";
import { type Feature, on } from "../core/feature";
import { ownedGroupsKey } from "../shared/auto-group";
import { groupColor, mayRename } from "../shared/group-plan";
import { t } from "../shared/i18n";
import { requireTabGroups } from "../shared/tab-groups";

const ID = "tab-group-names";
// Group ids already handled: each is named once, so a name the user changes or clears stays.
const DONE = `${ID}.done`;
const SOURCES = ["tab-groups-by-domain", "tab-groups-by-rules"].map(ownedGroupsKey);

// One run at a time, so that no group is handled twice.
let queue: Promise<unknown> = Promise.resolve();

async function nameGroups() {
  const stored = await browser.storage.session.get([...SOURCES, DONE]);
  const done = new Set((stored[DONE] ?? []) as number[]);
  const owned = SOURCES.flatMap((key) =>
    Object.entries((stored[key] ?? {}) as Record<string, string>),
  );
  for (const [id, name] of owned) {
    const groupId = Number(id);
    if (done.has(groupId)) continue;
    try {
      const group = await browser.tabGroups.get(groupId);
      if (mayRename(group.title, undefined)) {
        await browser.tabGroups.update(groupId, { title: name, color: groupColor(name) });
      }
    } catch (error) {
      await reportError(ID, "name a group", error);
    }
    // Also after a failure: a group that is gone stays in the owned list.
    done.add(groupId);
  }
  await browser.storage.session.set({ [DONE]: [...done] });
}

function run() {
  const result = queue.then(nameGroups);
  queue = result.catch(() => {});
  return result;
}

export const tabGroupNames: Feature = {
  id: ID,
  get name() {
    return t("tabGroupNamesName");
  },
  get description() {
    return t("tabGroupNamesDescription");
  },
  category: "tabgroups",
  permissions: ["tabGroups"],
  listeners: [
    on(
      () => browser.storage.onChanged,
      (changes: Record<string, unknown>, area: string) => {
        if (area === "session" && SOURCES.some((key) => key in changes)) return run();
      },
    ),
  ],
  start: () => {
    requireTabGroups();
    return run();
  },
  stop: async () => {
    await queue;
    await browser.storage.session.remove(DONE);
  },
};
