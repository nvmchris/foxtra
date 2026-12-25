import type { Feature } from "../core/feature";
import { send } from "../core/messaging";
import { getSetting, setting } from "../core/settings";
import { renderRows } from "../popup/rows";
import { groupColor } from "../shared/group-plan";
import { openAsGroup } from "../shared/open-group";
import { requireTabGroups } from "../shared/tab-groups";

const ID = "tab-groups-templates";
// One template per line: "Name | https://a.example https://b.example".
const LINE = String.raw`\s*[^|\s][^|]*\|\s*https?://\S+(?:\s+https?://\S+)*`;

export const templatesSetting = setting<string[]>(
  `${ID}.templates`,
  [],
  (v) =>
    Array.isArray(v) &&
    v.every((line) => typeof line === "string" && new RegExp(`^${LINE}$`, "u").test(line)),
);

export function parseTemplate(line: string) {
  const bar = line.indexOf("|");
  return {
    name: line.slice(0, bar).trim(),
    tabs: line
      .slice(bar + 1)
      .trim()
      .split(/\s+/)
      .map((url) => ({ url })),
  };
}

declare module "../core/messaging" {
  interface Messages {
    "tab-groups-templates/open": (data: { line: string; windowId: number }) => string;
  }
}

async function rows() {
  const windowId = (await browser.windows.getCurrent()).id as number;
  return (await getSetting(templatesSetting)).map((line) => ({
    name: parseTemplate(line).name,
    buttons: [{ label: "Open", run: () => send("tab-groups-templates/open", { line, windowId }) }],
  }));
}

export const tabGroupsTemplates: Feature = {
  id: ID,
  name: "Tab group templates",
  description:
    "Opens a fixed set of addresses as a tab group, from the toolbar popup. Templates are edited on the options page.",
  category: "tabgroups",
  permissions: ["tabGroups"],
  settings: [
    {
      setting: templatesSetting,
      control: {
        type: "list",
        label: "Templates, one per line: Name | https://a.example https://b.example",
        pattern: LINE,
      },
    },
  ],
  messages: {
    "tab-groups-templates/open": async ({ line, windowId }, sender) => {
      if (sender.tab) throw new Error("Only extension pages can open a template");
      if (!(await getSetting(templatesSetting)).includes(line)) {
        throw new Error("This template has changed");
      }
      const { name, tabs } = parseTemplate(line);
      return openAsGroup(windowId, name, groupColor(name), tabs);
    },
  },
  popup: {
    section: {
      title: "Group templates",
      render: (el) => renderRows(el, rows, "No templates yet. Add them on the options page."),
    },
  },
  start: requireTabGroups,
  stop: () => {},
};
