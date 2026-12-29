import type { Feature } from "../core/feature";
import { renderRows } from "../popup/rows";
import { formatLinks, type LinkItem } from "../shared/format-links";
import { t } from "../shared/i18n";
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
  return t("groupCopied", name, tabs.length);
}

export const tabGroupsExport: Feature = {
  id: "tab-groups-export",
  get name() {
    return t("tabGroupsExportName");
  },
  get description() {
    return t("tabGroupsExportDescription");
  },
  category: "tabgroups",
  permissions: ["tabs", "tabGroups"],
  popup: {
    section: {
      get title() {
        return t("tabGroupsExportTitle");
      },
      // The tabs are read before the click: the clipboard must be written directly in it.
      render: async (el) => {
        const groups = await listGroups();
        await renderRows(
          el,
          async () =>
            groups.map(({ name, tabs }) => ({
              name,
              buttons: [
                {
                  get label() {
                    return t("tabGroupsExportMarkdown");
                  },
                  run: () => copyGroup(name, tabs, "markdown"),
                },
                {
                  get label() {
                    return t("tabGroupsExportHtml");
                  },
                  run: () => copyGroup(name, tabs, "html"),
                },
              ],
            })),
          t("noTabGroups"),
        );
      },
    },
  },
  start: requireTabGroups,
  stop: () => {},
};
