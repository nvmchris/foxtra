import { reportError } from "../core/errors";
import { getSetting } from "../core/settings";
import { localizePage, t } from "../shared/i18n";
import { lastSeen, markSeen, parseChangelog, unseenReleases } from "./changelog";

// Replaced at build time by the text of CHANGELOG.md (see build.mjs).
declare const __CHANGELOG__: string;

localizePage();
const main = document.querySelector("main") as HTMLElement;
const text = (tag: string, content: string) => {
  const el = document.createElement(tag);
  el.textContent = content;
  return el;
};

/** CHANGELOG.md is not translated: English, also in a right-to-left layout. */
const english = <T extends HTMLElement>(el: T) => {
  el.lang = "en";
  el.dir = "ltr";
  return el;
};

async function show() {
  const version = browser.runtime.getManifest().version;
  const releases = unseenReleases(parseChangelog(__CHANGELOG__), await getSetting(lastSeen));
  if (releases.length === 0) main.append(text("p", t("changelogNothing")));
  for (const release of releases) {
    main.append(english(text("h2", release.title)));
    for (const group of release.groups) {
      if (group.heading) main.append(english(text("h3", group.heading)));
      const list = document.createElement("ul");
      list.append(...group.items.map((item) => text("li", item)));
      main.append(english(list));
    }
  }
  await markSeen(version);
}

show().catch((error) => {
  main.append(text("p", t("changelogFailed")));
  void reportError("core", "show the changelog", error);
});
