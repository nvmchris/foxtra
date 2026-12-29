import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import * as registry from "../src/registry";

const messages = JSON.parse(
  readFileSync(new URL("../static/_locales/en/messages.json", import.meta.url), "utf8"),
);
const guide = readFileSync(new URL("../docs/user-guide.md", import.meta.url), "utf8");

/** The text below `### <name>` up to the next heading. */
const sections = new Map(
  [...guide.matchAll(/^### (.+)\n([^#]*(?:#(?!#)[^#]*)*)/gm)].map(([, name, text]) => [
    name,
    text,
  ]),
);
const titles: Record<string, string> = {
  tabs: messages.permissionTabsTitle.message,
  tabGroups: messages.permissionTabGroupsTitle.message,
  sessions: messages.permissionSessionsTitle.message,
  cookies: messages.permissionCookiesTitle.message,
  notifications: messages.permissionNotificationsTitle.message,
  scripting: messages.permissionScriptingTitle.message,
  "<all_urls>": messages.permissionAllSitesTitle.message,
};

test("the user guide describes every feature and names its permissions", () => {
  for (const feature of Object.values(registry)) {
    const text = sections.get(feature.name);
    expect(text, feature.name).toBeDefined();
    const line = text?.split("\nPermissions: ")[1]?.split(".\n")[0];
    const needed = [...(feature.permissions ?? []), ...(feature.origins ?? [])];
    const expected = needed.map((p) => titles[p]).join(", ") || "none";
    expect(line, feature.name).toBe(expected);
  }
});
