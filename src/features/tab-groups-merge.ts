import type { Feature } from "../core/feature";
import { send } from "../core/messaging";
import { renderRows } from "../popup/rows";
import { findSameNameGroups, planMerge, type UndoGroup } from "../shared/group-plan";
import { requireTabGroups } from "../shared/tab-groups";

const ID = "tab-groups-merge";
// The groups as they were before each merge, newest last. Tab ids only, and only until
// Firefox restarts, which gives every tab a new id anyway.
const UNDO = `${ID}.undo`;

declare module "../core/messaging" {
  interface Messages {
    "tab-groups-merge/merge": (data: { targetId: number; confirmed: boolean }) => string;
    "tab-groups-merge/undo": (data: null) => string;
  }
}

const readStack = async () =>
  ((await browser.storage.session.get(UNDO))[UNDO] ?? []) as UndoGroup[][];

/** Groups of the same name that can be merged. Private windows are left out. */
async function mergeable() {
  const [groups, all] = await Promise.all([browser.tabGroups.query({}), browser.tabs.query({})]);
  const tabs = all.filter((t) => !t.incognito);
  return findSameNameGroups(groups, tabs).map((set) => ({
    title: set.title,
    count: set.sourceIds.length + 1,
    plan: planMerge(set, groups, tabs),
  }));
}

async function merge(targetId: number, confirmed: boolean) {
  const found = (await mergeable()).find((m) => m.plan.targetId === targetId);
  if (!found) throw new Error("These groups have changed");
  const { plan } = found;
  if (plan.crossWindow && !confirmed) throw new Error("Confirm to move tabs between windows");
  // Stored before anything moves, so that a merge that stops halfway can still be undone.
  await browser.storage.session.set({ [UNDO]: [...(await readStack()), plan.undo] });
  // Moved into the window first: Firefox destroys tabs that `group` pulls out of a window
  // which stays open.
  const { windowId } = await browser.tabGroups.get(targetId);
  const elsewhere = plan.undo.filter((g) => g.windowId !== windowId).flatMap((g) => g.tabs);
  if (elsewhere.length) {
    await browser.tabs.move(
      elsewhere.map((t) => t.id),
      { windowId, index: -1 },
    );
  }
  // A move can fail silently: a tab still elsewhere must not be pulled over by `group`.
  const here = new Set((await browser.tabs.query({ windowId })).map((t) => t.id));
  const tabIds = plan.tabIds.filter((id) => here.has(id));
  await browser.tabs.group({ tabIds, groupId: targetId });
  return `Merged. Tabs moved: ${tabIds.length}.`;
}

async function undo() {
  const stack = await readStack();
  const last = stack.at(-1);
  if (!last) throw new Error("Nothing to undo");
  const open = await browser.tabs.query({});
  const movable = new Set(open.filter((t) => !t.pinned).map((t) => t.id));
  const groups = last
    .map((g) => ({ ...g, tabs: g.tabs.filter((t) => movable.has(t.id)) }))
    .filter((g) => g.tabs.length > 0);
  const ids = groups.flatMap((g) => g.tabs.map((t) => t.id));
  if (ids.length) {
    // Out of the merged group first: moving a grouped tab elsewhere would not be reliable.
    await browser.tabs.ungroup(ids);
    // Parked at the end, so that no tab still to be placed takes up an earlier position.
    await browser.tabs.move(ids, { index: -1 });
    const windows = new Map<number, number>();
    for (const { windowId } of groups) {
      if (open.some((t) => t.windowId === windowId)) windows.set(windowId, windowId);
    }
    const back = groups
      .flatMap((g) => g.tabs.map((t) => ({ ...t, from: g.windowId })))
      .sort((a, b) => a.index - b.index);
    for (const { id, index, from } of back) {
      const windowId = windows.get(from);
      if (windowId === undefined) {
        // The window closed when its last tab left: this tab opens its replacement.
        const made = await browser.windows.create({ tabId: id });
        windows.set(from, made.id as number);
      } else {
        await browser.tabs.move(id, { windowId, index });
      }
    }
    for (const g of groups) {
      const groupId = await browser.tabs.group({
        tabIds: g.tabs.map((t) => t.id),
        createProperties: { windowId: windows.get(g.windowId) as number },
      });
      const { title, color, collapsed } = g;
      await browser.tabGroups.update(groupId, { title, color, collapsed });
    }
  }
  await browser.storage.session.set({ [UNDO]: stack.slice(0, -1) });
  return `Undone. Tabs moved back: ${ids.length}.`;
}

// One change at a time, so that a double click cannot merge or undo twice at once.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}

async function rows() {
  const merges = (await mergeable()).map(({ title, count, plan }) => ({
    name: `${title} (${count} groups${plan.crossWindow ? ", across windows" : ""})`,
    buttons: [
      {
        label: "Merge",
        confirm: plan.crossWindow,
        run: () =>
          send("tab-groups-merge/merge", { targetId: plan.targetId, confirmed: plan.crossWindow }),
      },
    ],
  }));
  if ((await readStack()).length === 0) return merges;
  const last = {
    name: "Last merge",
    buttons: [{ label: "Undo", run: () => send("tab-groups-merge/undo", null) }],
  };
  return [...merges, last];
}

export const tabGroupsMerge: Feature = {
  id: ID,
  name: "Merge tab groups with the same name",
  description:
    "Merges groups that share a name, from the toolbar popup, also across windows after a confirmation. A merge can be undone until Firefox restarts. Private windows are left out.",
  category: "tabgroups",
  permissions: ["tabs", "tabGroups"],
  messages: {
    "tab-groups-merge/merge": ({ targetId, confirmed }, sender) => {
      if (sender.tab) throw new Error("Only extension pages can merge groups");
      return serial(() => merge(targetId, confirmed));
    },
    "tab-groups-merge/undo": (_data, sender) => {
      if (sender.tab) throw new Error("Only extension pages can merge groups");
      return serial(undo);
    },
  },
  popup: {
    section: {
      title: "Merge groups",
      render: (el) => renderRows(el, rows, "No groups share a name."),
    },
  },
  start: requireTabGroups,
  stop: async () => {
    await queue;
    await browser.storage.session.remove(UNDO);
  },
};
