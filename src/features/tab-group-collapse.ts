import { onAlarm, scheduleAlarm } from "../core/alarms";
import { reportError } from "../core/errors";
import { type Feature, on } from "../core/feature";
import { getSetting, setting } from "../core/settings";
import { collapseGroup, requireTabGroups } from "../shared/tab-groups";

const idleMinutes = setting(
  "tab-group-collapse.idleMinutes",
  30,
  (v) => typeof v === "number" && Number.isInteger(v) && v >= 1,
);

const openedKey = "tab-group-collapse.opened";
const alarm = { featureId: "tab-group-collapse", name: "check" };

// One write at a time, so that none gets lost.
let writes: Promise<unknown> = Promise.resolve();

// Group ids do not survive a restart, so the times live in storage.session.
const readOpened = async () =>
  ((await browser.storage.session.get(openedKey))[openedKey] ?? {}) as Record<number, number>;

// Firefox does not activate a tab when the user expands a group, so its tabs look idle.
// Expanding counts as use, so the group is not collapsed again at once.
const onGroupUpdated = on(
  () => browser.tabGroups.onUpdated,
  (group: browser.tabGroups.TabGroup) => {
    if (group.collapsed) return;
    const write = writes.then(async () => {
      const opened = await readOpened();
      await browser.storage.session.set({ [openedKey]: { ...opened, [group.id]: Date.now() } });
    });
    writes = write.catch(() => {});
    return write;
  },
);

async function collapseIdle() {
  const [tabs, opened, minutes] = await Promise.all([
    browser.tabs.query({}),
    readOpened(),
    getSetting(idleMinutes),
  ]);
  const active = new Set<number>();
  const used = new Map<number, number>();
  for (const tab of tabs) {
    if (tab.groupId === undefined || tab.groupId < 0) continue;
    if (tab.active) active.add(tab.groupId);
    used.set(tab.groupId, Math.max(used.get(tab.groupId) ?? 0, tab.lastAccessed ?? 0));
  }
  const cutoff = Date.now() - minutes * 60_000;
  for (const [groupId, lastUsed] of used) {
    if (active.has(groupId) || Math.max(lastUsed, opened[groupId] ?? 0) >= cutoff) continue;
    // The group may be gone by now. That must not stop the others.
    await collapseGroup(groupId).catch((error) =>
      reportError(alarm.featureId, "collapse a group", error),
    );
  }
}

export const tabGroupCollapse: Feature = {
  id: "tab-group-collapse",
  name: "Collapse inactive tab groups",
  description:
    "Collapses tab groups that were not used for the idle time. The group with the active tab stays open.",
  category: "tabgroups",
  permissions: ["tabGroups"],
  settings: [{ setting: idleMinutes, control: { type: "number", label: "Idle minutes", min: 1 } }],
  listeners: [onGroupUpdated, onAlarm(alarm.featureId, alarm.name, collapseIdle)],
  // Checked every minute, since alarms run at most about once a minute.
  start: () => {
    requireTabGroups();
    return scheduleAlarm(alarm.featureId, alarm.name, { periodInMinutes: 1 });
  },
  stop: async () => {
    await writes;
    await browser.storage.session.remove(openedKey);
  },
};
