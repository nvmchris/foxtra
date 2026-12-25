import { reportError } from "../core/errors";
import type { Feature } from "../core/feature";
import type { PopupSection } from "../popup/actions";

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
            title: tab.title || tab.url || "Untitled tab",
            time: lastModified,
          },
        ]
      : [],
  );
}

const section: PopupSection = {
  title: "Recently closed tabs",
  render(el) {
    const doc = el.ownerDocument;
    const list = doc.createElement("ul");
    const note = doc.createElement("p");
    note.setAttribute("role", "status");
    el.append(list, note);
    if (!browser.sessions) {
      note.textContent =
        "Reopening needs the sessions and tabs permissions. Turn this feature off and on again.";
      return;
    }
    browser.sessions
      .getRecentlyClosed()
      .then((sessions) => {
        const tabs = closedTabs(sessions);
        note.textContent = tabs.length ? "" : "No closed tabs to show.";
        list.replaceChildren(...tabs.map((closed) => item(doc, closed, note)));
      })
      .catch((error) => {
        note.textContent = "Could not read the closed tabs.";
        reportError("recently-closed", "read closed tabs", error);
      });
  },
};

function item(doc: Document, closed: ClosedTab, note: HTMLElement) {
  const row = doc.createElement("li");
  const title = doc.createElement("span");
  title.textContent = closed.title;
  const time = doc.createElement("time");
  time.dateTime = new Date(closed.time).toISOString();
  time.textContent = new Date(closed.time).toLocaleString();
  const button = doc.createElement("button");
  button.type = "button";
  button.textContent = "Reopen";
  button.setAttribute("aria-label", `Reopen ${closed.title}`);
  button.addEventListener("click", () => {
    browser.sessions
      .restore(closed.sessionId)
      .then(() => row.remove())
      .catch((error) => {
        note.textContent = "That tab could not be reopened.";
        reportError("recently-closed", "restore a tab", error);
      });
  });
  row.append(title, " ", time, " ", button);
  return row;
}

export const recentlyClosed: Feature = {
  id: "recently-closed",
  name: "Reopen closed tabs",
  description: "Lists recently closed tabs in the toolbar popup, so you can reopen them.",
  category: "tabs",
  // Without "tabs" Firefox leaves out the titles and addresses of closed tabs.
  permissions: ["sessions", "tabs"],
  popup: { section },
  // Nothing to start or stop: the list is read from Firefox each time the popup opens.
  start: () => {},
  stop: () => {},
};
