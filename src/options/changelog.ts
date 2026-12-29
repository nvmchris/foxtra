import { type Install, readInstall } from "../core/lifecycle";
import { getSetting, setSetting, setting, watchSetting } from "../core/settings";
import { t } from "../shared/i18n";
import type { Section } from "./sections";

/** The version whose changelog the user last opened. */
export const lastSeen = setting<string>("changelog.lastSeen", "", (v) => typeof v === "string");

export interface ChangelogGroup {
  heading: string;
  items: string[];
}

export interface ChangelogRelease {
  title: string;
  groups: ChangelogGroup[];
}

/** Keep a Changelog text: `## [title]` releases, `### Kind` groups, `- item` lines. Other text is ignored. */
export function parseChangelog(text: string): ChangelogRelease[] {
  const releases: ChangelogRelease[] = [];
  let release: ChangelogRelease | undefined;
  let group: ChangelogGroup | undefined;
  const open = (heading: string) => {
    group = { heading, items: [] };
    release?.groups.push(group);
    return group;
  };
  for (const line of text.split("\n")) {
    const title = /^## \[([^\]]+)\]/.exec(line);
    const sub = /^### (.+)/.exec(line);
    const item = /^- (.+)/.exec(line);
    if (title) {
      release = { title: title[1], groups: [] };
      releases.push(release);
      group = undefined;
    } else if (sub) {
      open(sub[1].trim());
    } else if (item && release) {
      (group ?? open("")).items.push(item[1].trim());
    }
  }
  return releases;
}

/** The releases newer than `seen`; all of them if `seen` is not one of their titles. */
export function unseenReleases(releases: ChangelogRelease[], seen: string) {
  const index = releases.findIndex((r) => r.title === seen);
  return index < 0 ? releases : releases.slice(0, index);
}

/** Only an update is news, and only until its changelog has been opened. */
export const isUnread = (install: Install | undefined, seen: string, version: string) =>
  install?.kind === "update" && seen !== version;

/** Opening the changelog counts as seeing it. */
export const markSeen = (version: string) => setSetting(lastSeen, version);

/** A link on the options page; its marker is text, not colour alone. */
export const changelog: Section = (main) => {
  const link = document.createElement("a");
  link.href = "changelog.html";
  link.target = "_blank";
  link.textContent = t("changelogLink");
  const mark = document.createElement("span");
  mark.className = "state";
  const note = document.createElement("p");
  note.append(link, mark);
  main.append(note);

  const version = browser.runtime.getManifest().version;
  let install: Install | undefined;
  let seen = "";
  const update = () => {
    mark.textContent = isUnread(install, seen, version) ? t("changelogNew") : "";
  };
  void readInstall().then((value) => {
    install = value;
    update();
  });
  void getSetting(lastSeen).then((value) => {
    seen = value;
    update();
  });
  watchSetting(lastSeen, (value) => {
    seen = value;
    update();
  });
};
