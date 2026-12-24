import type { Feature } from "../core/feature";
import { send } from "../core/messaging";
import { getSetting, type Setting, setSetting, setting } from "../core/settings";
import type { PopupSection } from "../popup/actions";
import { closedTabs, closeTabs, reopenTabs } from "../shared/close-tabs";
import { tabAgeMs } from "./tab-stats";

const CLOSED = "forgotten-tabs.closed";

declare module "../core/messaging" {
  interface Messages {
    "forgotten-tabs/close": (data: { id: number }) => number;
    "forgotten-tabs/reopen": (data: null) => number;
  }
}

const onlyPages = (sender: browser.runtime.MessageSender) => {
  if (sender.tab) throw new Error("Only extension pages can do this");
};

const DAY = 24 * 3_600_000;
/** Most addresses the kept and the saved list each hold. A full list refuses; nothing is dropped. */
const LIMIT = 200;
const urlList = (key: string) => setting<string[]>(key, [], Array.isArray);
const keptSetting = urlList("forgotten-tabs.keep");
const savedSetting = urlList("forgotten-tabs.saved");

export const daysSetting = setting<number>(
  "forgotten-tabs.days",
  7,
  (value) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 3650,
);

type Candidate = Partial<
  Pick<
    browser.tabs.Tab,
    "id" | "url" | "title" | "lastAccessed" | "incognito" | "pinned" | "audible" | "active"
  >
>;

/** Tabs unused for more than `days`, longest unused first. Pinned, audible, active and private tabs are never listed. */
export function selectForgotten<T extends Candidate>(
  tabs: T[],
  now: number,
  days: number,
  kept: string[],
): T[] {
  return tabs
    .flatMap((tab) => {
      const age = tabAgeMs(tab, now);
      const listable =
        tab.id !== undefined &&
        tab.url &&
        !kept.includes(tab.url) &&
        !tab.incognito &&
        !tab.pinned &&
        !tab.audible &&
        !tab.active;
      return listable && age !== undefined && age > days * DAY ? [{ tab, age }] : [];
    })
    .sort((a, b) => b.age - a.age)
    .map(({ tab }) => tab);
}

/** The list with `url` added once. */
export const withUrl = (list: string[], url: string) =>
  list.includes(url) ? list : [...list, url];

async function readList(list: Setting<string[]>) {
  const value: unknown[] = await getSetting(list);
  return value.filter((item): item is string => typeof item === "string");
}

// One change at a time, so that quick clicks cannot overwrite each other.
let queue: Promise<unknown> = Promise.resolve();

function change(list: Setting<string[]>, edit: (urls: string[]) => string[]) {
  const done = queue.then(async () => {
    const urls = edit(await readList(list));
    await setSetting(list, urls);
    return urls;
  });
  queue = done.catch(() => {});
  return done;
}

const isWebUrl = (url: string) => /^https?:/i.test(url);

interface Row {
  key: string;
  item: HTMLElement;
  buttons: HTMLElement[];
  update?(): void;
}

/**
 * Removes and adds rows without touching the others, so that focus stays where it is. If the
 * focused row goes, focus moves to the same button of the next row, the previous one, or `fallback`.
 */
function syncRows(
  ul: HTMLElement,
  shown: Row[],
  wanted: [string, () => Row][],
  fallback: HTMLElement,
): Row[] {
  const keys = new Set(wanted.map(([key]) => key));
  const stays = (row: Row) => keys.has(row.key);
  const active = ul.ownerDocument.activeElement as HTMLElement;
  const at = shown.findIndex((row) => row.item.contains(active));
  let next: HTMLElement | undefined;
  if (at >= 0 && !stays(shown[at])) {
    const row = shown.slice(at + 1).find(stays) ?? shown.slice(0, at).reverse().find(stays);
    const index = shown[at].buttons.indexOf(active);
    next = row ? row.buttons[Math.min(index, row.buttons.length - 1)] : fallback;
  }
  for (const row of shown) if (!stays(row)) row.item.remove();
  const rows = wanted.map(([key, make], index) => {
    let row = shown.find((old) => old.key === key);
    if (!row) {
      row = make();
      ul.insertBefore(row.item, ul.children[index] ?? null);
    }
    row.update?.();
    return row;
  });
  next?.focus();
  return rows;
}

/** Lists forgotten, saved and kept pages. Only the user's second Close press closes a tab. */
async function draw(el: HTMLElement) {
  const doc = el.ownerDocument;
  el.textContent = "Checking tabs...";
  const allowed = await browser.permissions.contains({ permissions: ["tabs"] });
  let [days, kept, saved, tabs] = await Promise.all([
    getSetting(daysSetting),
    readList(keptSetting),
    readList(savedSetting),
    allowed ? browser.tabs.query({}) : ([] as browser.tabs.Tab[]),
  ]);
  const now = Date.now();

  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  };
  const status = make("p");
  status.setAttribute("role", "status");
  const say = (text: string) => {
    status.textContent = text;
  };

  const button = (text: string, of: string, run: (event: MouseEvent) => void) => {
    const control = make("button", text);
    control.type = "button";
    control.setAttribute("aria-label", `${text}: ${of}`);
    control.addEventListener("click", run);
    // A held Enter key must not run through the rows that take over the focus.
    control.addEventListener("keydown", (event) => {
      if (event.repeat) event.preventDefault();
    });
    return control;
  };
  const row = (key: string, title: HTMLElement, buttons: HTMLElement[]): Row => {
    const item = make("li");
    const actions = make("div");
    actions.append(...buttons);
    item.append(title, actions);
    return { key, item, buttons };
  };

  /** Writes a list, then shows the result. */
  const store = (
    list: Setting<string[]>,
    edit: (urls: string[]) => string[],
    failed: string,
    full = "",
  ) => {
    say("");
    let refused = false;
    change(list, (urls) => {
      const result = edit(urls);
      refused = result.length > urls.length && result.length > LIMIT;
      return refused ? urls : result;
    })
      .then((urls) => {
        if (list === keptSetting) kept = urls;
        else saved = urls;
        if (refused) say(full);
        sync();
      })
      .catch(() => say(failed));
  };
  const without = (url: string) => (urls: string[]) => urls.filter((item) => item !== url);

  const tabRow = (tab: browser.tabs.Tab): Row => {
    const url = tab.url ?? "";
    const name = tab.title || url;
    const title = make("p");
    const keep = button("Keep", name, () =>
      store(
        keptSetting,
        (urls) => withUrl(urls, url),
        "Could not keep the page.",
        `The kept list is full (${LIMIT}). Stop keeping a page first.`,
      ),
    );
    const save = button("Save", name, () =>
      store(
        savedSetting,
        (urls) => withUrl(urls, url),
        "Could not save the page.",
        `The saved list is full (${LIMIT}). Remove a saved page first.`,
      ),
    );
    let armed = false;
    const arm = (on: boolean) => {
      armed = on;
      close.textContent = on ? "Close?" : "Close";
      close.setAttribute("aria-label", on ? `Close? ${name}` : `Close: ${name}`);
      say(on ? `Press again to close ${name}. You can reopen it here.` : "");
    };
    const close = button("Close", name, (event) => {
      // The second half of a double-click is not a confirmation.
      if (event.detail > 1) return;
      if (!armed) return arm(true);
      // The background checks locks and unsaved forms, and records the tab for reopening.
      send("forgotten-tabs/close", { id: tab.id as number })
        .then((closed) => {
          if (!closed) {
            arm(false);
            return say("Kept: the tab is locked, has unsaved input or is not a web page.");
          }
          tabs = tabs.filter((other) => other.id !== tab.id);
          say("");
          reopen.hidden = false;
          sync();
        })
        .catch(() => {
          arm(false);
          say("Could not close the tab.");
        });
    });
    close.addEventListener("blur", () => {
      if (armed) arm(false);
    });
    return {
      ...row(String(tab.id), title, [keep, save, close]),
      update() {
        title.textContent = `${name} (${saved.includes(url) ? "saved" : "not saved"})`;
      },
    };
  };

  const reopen = make("button", "Reopen closed tabs");
  reopen.type = "button";
  reopen.hidden = (await closedTabs(CLOSED)).length === 0;
  reopen.addEventListener("click", () => {
    send("forgotten-tabs/reopen", null)
      .then(async (count) => {
        say(`Reopened tabs: ${count}.`);
        reopen.hidden = (await closedTabs(CLOSED)).length === 0;
        tabs = await browser.tabs.query({});
        sync();
      })
      .catch(() => say("Could not reopen the tabs."));
  });

  const savedRow = (url: string): Row => {
    const open = button("Open", url, () => {
      browser.tabs.create({ url }).catch(() => say("Could not open the page."));
    });
    const remove = button("Remove", url, () =>
      store(savedSetting, without(url), "Could not remove the page."),
    );
    return row(url, make("p", url), isWebUrl(url) ? [open, remove] : [remove]);
  };

  const keptRow = (url: string): Row => {
    const unkeep = button("Stop keeping", url, () =>
      store(keptSetting, without(url), "Could not change the kept list."),
    );
    return row(url, make("p", url), [unkeep]);
  };

  const label = make("label", "Unused for more than (days) ");
  const input = make("input");
  input.type = "number";
  input.min = "1";
  input.max = "3650";
  input.value = String(days);
  label.append(input);
  input.addEventListener("change", () => {
    const value = input.valueAsNumber;
    if (!daysSetting.isValid(value)) return say("Enter a whole number of days from 1 to 3650.");
    say("");
    setSetting(daysSetting, value)
      .then(() => {
        days = value;
        sync();
      })
      .catch(() => say("Could not save the number of days."));
  });

  const list = make("ul");
  const empty = make(
    "p",
    allowed
      ? "No forgotten tabs."
      : 'Foxtra has no permission to see your tabs. Allow "Access browser tabs" for Foxtra in the Add-ons Manager.',
  );
  const savedHeading = make("h3", "Saved pages");
  const savedList = make("ul");
  const keptHeading = make("h3", "Kept pages");
  const keptList = make("ul");

  let tabRows: Row[] = [];
  let savedRows: Row[] = [];
  let keptRows: Row[] = [];
  function sync() {
    const forgotten = selectForgotten(tabs, now, days, kept);
    tabRows = syncRows(
      list,
      tabRows,
      forgotten.map((tab) => [String(tab.id), () => tabRow(tab)]),
      input,
    );
    savedRows = syncRows(
      savedList,
      savedRows,
      saved.map((url) => [url, () => savedRow(url)]),
      input,
    );
    keptRows = syncRows(
      keptList,
      keptRows,
      kept.map((url) => [url, () => keptRow(url)]),
      input,
    );
    empty.hidden = tabRows.length > 0;
    savedHeading.hidden = savedRows.length === 0;
    keptHeading.hidden = keptRows.length === 0;
  }
  el.replaceChildren(
    label,
    list,
    empty,
    status,
    reopen,
    savedHeading,
    savedList,
    keptHeading,
    keptList,
  );
  sync();
}

const forgottenSection: PopupSection = {
  title: "Forgotten tabs",
  render(el) {
    draw(el).catch(() => {
      el.textContent = "Could not check the tabs.";
    });
  },
};

export const forgottenTabs: Feature = {
  id: "forgotten-tabs",
  name: "Forgotten tabs",
  description:
    "Lists tabs not used for a set number of days, with buttons to keep, save or close each, and the saved pages.",
  category: "tabs",
  // "cookies" lets a reopened tab return to its container.
  permissions: ["tabs", "cookies"],
  // Declared, so that export, backup, sync and reset cover them.
  settings: [
    {
      setting: daysSetting,
      control: { type: "number", label: "Days without use", min: 1, max: 3650 },
    },
    { setting: keptSetting, control: { type: "list", label: "Kept pages" } },
    { setting: savedSetting, control: { type: "list", label: "Saved pages" } },
  ],
  popup: { section: forgottenSection },
  messages: {
    "forgotten-tabs/close": ({ id }, sender) => {
      onlyPages(sender);
      return closeTabs(CLOSED, [id]);
    },
    "forgotten-tabs/reopen": (_data, sender) => {
      onlyPages(sender);
      return reopenTabs(CLOSED);
    },
  },
  // Nothing runs in the background: the list is made when the popup opens.
  start() {},
  stop() {},
};
