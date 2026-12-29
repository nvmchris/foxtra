import { reportError } from "../core/errors";
import type { Feature } from "../core/feature";
import type { PopupSection } from "../popup/actions";
import { t } from "../shared/i18n";
import { formatDateTime } from "../shared/locale";

export interface ClosedTab {
  sessionId: string;
  title: string;
  /** Milliseconds since the epoch. */
  time: number;
}

/** Closed tabs only: no windows, no private tabs, no entries without an id to restore. */
export function closedTabs(sessions: browser.sessions.Session[]): ClosedTab[] {
  return sessions.flatMap(({ tab, lastModified }) =>
    tab && tab.incognito !== true && tab.sessionId
      ? [
          {
            sessionId: tab.sessionId,
            title: tab.title || tab.url || t("untitledTab"),
            time: lastModified,
          },
        ]
      : [],
  );
}

const section: PopupSection = {
  get title() {
    return t("recentlyClosedTitle");
  },
  render(el) {
    const doc = el.ownerDocument;
    const list = doc.createElement("ul");
    const note = doc.createElement("p");
    note.setAttribute("role", "status");
    el.append(list, note);
    if (!browser.sessions) {
      note.textContent = t("recentlyClosedNeedsPermission");
      return;
    }
    browser.sessions
      .getRecentlyClosed()
      .then((sessions) => {
        const tabs = closedTabs(sessions);
        note.textContent = tabs.length ? "" : t("noClosedTabs");
        list.replaceChildren(...tabs.map((closed) => item(doc, closed, note)));
      })
      .catch((error) => {
        note.textContent = t("couldNotReadClosed");
        reportError("recently-closed", "read closed tabs", error);
      });
  },
};

function item(doc: Document, closed: ClosedTab, note: HTMLElement) {
  const row = doc.createElement("li");
  const title = doc.createElement("span");
  title.textContent = closed.title;
  title.dir = "auto";
  const time = doc.createElement("time");
  time.dateTime = new Date(closed.time).toISOString();
  time.textContent = formatDateTime(closed.time);
  // A date keeps its own order in a right-to-left layout.
  time.dir = "auto";
  const button = doc.createElement("button");
  button.type = "button";
  button.textContent = t("reopen");
  button.setAttribute("aria-label", t("reopenTab", closed.title));
  button.addEventListener("click", () => {
    browser.sessions
      .restore(closed.sessionId)
      .then(() => row.remove())
      .catch((error) => {
        note.textContent = t("tabNotReopened");
        reportError("recently-closed", "restore a tab", error);
      });
  });
  row.append(title, " ", time, " ", button);
  return row;
}

export const recentlyClosed: Feature = {
  id: "recently-closed",
  get name() {
    return t("recentlyClosedName");
  },
  get description() {
    return t("recentlyClosedDescription");
  },
  category: "tabs",
  // Without "tabs" Firefox leaves out the titles and addresses of closed tabs.
  permissions: ["sessions", "tabs"],
  popup: { section },
  // Nothing to start or stop: the list is read from Firefox each time the popup opens.
  start: () => {},
  stop: () => {},
};
