import type { Feature } from "../core/feature";
import { renderRows } from "../popup/rows";
import { formatLinks, type LinkItem } from "../shared/format-links";
import { listGroups, requireTabGroups } from "../shared/tab-groups";

/** The markup is also the plain text, so that pasting into an editor gives Markdown or HTML. */
export async function copyGroup(
  name: string,
  tabs: readonly LinkItem[],
  format: "markdown" | "html",
): Promise<string> {
  const text = formatLinks(tabs, format, name);
  if (format === "markdown") await navigator.clipboard.writeText(text);
  else {
    const item = (type: string) => new Blob([text], { type });
    await navigator.clipboard.write([
      new ClipboardItem({ "text/plain": item("text/plain"), "text/html": item("text/html") }),
    ]);
  }
  return `Copied ${name}. Tabs: ${tabs.length}.`;
}

export const tabGroupsExport: Feature = {
  id: "tab-groups-export",
  name: "Export a tab group as links",
  description: "Copies the links of a group, with its name, as Markdown or HTML.",
  category: "tabgroups",
  permissions: ["tabs", "tabGroups"],
  popup: {
    section: {
      title: "Copy a group as links",
      // The tabs are read before the click: the clipboard must be written directly in it.
      render: async (el) => {
        const groups = await listGroups();
        await renderRows(
          el,
          async () =>
            groups.map(({ name, tabs }) => ({
              name,
              buttons: [
                { label: "Copy Markdown", run: () => copyGroup(name, tabs, "markdown") },
                { label: "Copy HTML", run: () => copyGroup(name, tabs, "html") },
              ],
            })),
          "No tab groups.",
        );
      },
    },
  },
  start: requireTabGroups,
  stop: () => {},
};
