import { expect, test, vi } from "vitest";
import { audibleTabs } from "../src/features/audible-tabs";
import { FakeEvent, fakeBrowser } from "./fake-browser";

type Tab = {
  id: number;
  windowId: number;
  title?: string;
  audible?: boolean;
  mutedInfo?: { muted: boolean };
  incognito?: boolean;
};

interface FakeDoc {
  createElement(tag: string): FakeElement;
  defaultView: EventTarget;
  activeElement?: FakeElement;
}

/** Just enough of the DOM to check what the section builds. */
class FakeElement {
  children: FakeElement[] = [];
  parent: FakeElement | undefined;
  textContent = "";
  className = "";
  tabIndex = 0;
  focus() {
    this.ownerDocument.activeElement = this;
  }
  private attrs = new Map<string, string>();
  private handlers = new Map<string, () => unknown>();
  constructor(
    readonly tagName: string,
    readonly ownerDocument: FakeDoc,
  ) {}
  append(...nodes: FakeElement[]) {
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }
  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }
  getAttribute(name: string) {
    return this.attrs.get(name) ?? null;
  }
  addEventListener(type: string, listener: () => unknown) {
    this.handlers.set(type, listener);
  }
  click() {
    return this.handlers.get("click")?.();
  }
  remove() {
    if (this.parent)
      this.parent.children = this.parent.children.filter((c) => c !== this);
  }
}

const view = new EventTarget();
const doc: FakeDoc = {
  createElement: (tag: string) => new FakeElement(tag, doc),
  defaultView: view,
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(tabs: Tab[], windows: { id: number; incognito: boolean }[]) {
  const { browser } = fakeBrowser();
  const onUpdated = new FakeEvent<[number, unknown, Tab]>();
  const onRemoved = new FakeEvent<[number, unknown]>();
  const update = vi.fn(async () => ({}));
  const windowUpdate = vi.fn(async () => ({}));
  Object.assign(browser.tabs, {
    query: vi.fn(async (filter: { audible?: boolean }) =>
      tabs.filter((tab) => (filter.audible ? tab.audible === true : true)),
    ),
    update,
    onUpdated,
    onRemoved,
  });
  Object.assign(browser, {
    windows: { getAll: async () => windows, update: windowUpdate },
  });
  const root = new FakeElement("div", doc);
  audibleTabs.popup?.section?.render(root as unknown as HTMLElement);
  return { root, onUpdated, onRemoved, update, windowUpdate };
}

/** The list element of the section and its rows. */
const rowsOf = (root: FakeElement) => root.children[1].children;
const noteOf = (root: FakeElement) => root.children[0].textContent;
const button = (row: FakeElement, index: number) => row.children[index + 2];

const music: Tab = { id: 1, windowId: 1, title: "Music", audible: true };
const video: Tab = {
  id: 2,
  windowId: 1,
  title: "Video",
  audible: true,
  mutedInfo: { muted: false },
};
const privateTab: Tab = {
  id: 3,
  windowId: 2,
  title: "Secret",
  audible: true,
  incognito: true,
};
const windows = [
  { id: 1, incognito: false },
  { id: 2, incognito: true },
];

test("the feature needs the tabs permission to show titles", () => {
  expect(audibleTabs.permissions).toEqual(["tabs"]);
});

test("lists audible tabs and leaves out private windows", async () => {
  const { root } = setup([music, video, privateTab], windows);
  await flush();
  expect(rowsOf(root).map((row) => row.children[0].textContent)).toEqual([
    "Music",
    "Video",
  ]);
});

test("says so when no tab plays sound", async () => {
  const { root } = setup([], windows);
  await flush();
  expect(noteOf(root)).toBe("No tabs are playing sound.");
});

test("the buttons are named after the tab title, and titles are text", async () => {
  const { root } = setup([{ ...music, title: "<img src=x>" }], windows);
  await flush();
  const [row] = rowsOf(root);
  expect(row.children[0].textContent).toBe("<img src=x>");
  expect(button(row, 0).getAttribute("aria-label")).toBe("Mute <img src=x>");
  expect(button(row, 1).getAttribute("aria-label")).toBe("Jump to <img src=x>");
});

test("a tab that starts playing appears, and one that stops leaves", async () => {
  const { root, onUpdated } = setup([music], windows);
  await flush();
  onUpdated.emit(2, { audible: true }, video);
  await flush();
  expect(rowsOf(root).map((row) => row.children[0].textContent)).toEqual([
    "Music",
    "Video",
  ]);
  onUpdated.emit(1, { audible: false }, { ...music, audible: false });
  expect(rowsOf(root).map((row) => row.children[0].textContent)).toEqual([
    "Video",
  ]);
});

test("a private tab that starts playing is not added", async () => {
  const { root, onUpdated } = setup([], windows);
  await flush();
  onUpdated.emit(3, { audible: true }, privateTab);
  await flush();
  expect(rowsOf(root)).toHaveLength(0);
});

test("a muted tab stays in the list so that it can be unmuted", async () => {
  const { root, onUpdated } = setup([music], windows);
  await flush();
  // Firefox keeps a muted tab audible while it plays.
  const muted = { ...music, mutedInfo: { muted: true } };
  onUpdated.emit(1, { mutedInfo: { muted: true } }, muted);
  const [row] = rowsOf(root);
  expect(row.children[1].textContent).toBe("(muted)");
  expect(button(row, 0).getAttribute("aria-label")).toBe("Unmute Music");
});

test("a closed tab leaves the list", async () => {
  const { root, onRemoved } = setup([music, video], windows);
  await flush();
  onRemoved.emit(1, {});
  expect(rowsOf(root).map((row) => row.children[0].textContent)).toEqual([
    "Video",
  ]);
});

test("the mute button mutes and then unmutes the tab", async () => {
  const { root, update } = setup([music], windows);
  await flush();
  const [row] = rowsOf(root);
  await button(row, 0).click();
  expect(update).toHaveBeenLastCalledWith(1, { muted: true });
  expect(button(row, 0).getAttribute("aria-label")).toBe("Unmute Music");
  await button(row, 0).click();
  expect(update).toHaveBeenLastCalledWith(1, { muted: false });
});

test("the jump button activates the tab and focuses its window", async () => {
  const { root, update, windowUpdate } = setup([music, video], windows);
  await flush();
  await button(rowsOf(root)[1], 1).click();
  expect(update).toHaveBeenLastCalledWith(2, { active: true });
  expect(windowUpdate).toHaveBeenLastCalledWith(1, { focused: true });
});

test("the listeners are removed when the popup closes", async () => {
  const { onUpdated, onRemoved } = setup([music], windows);
  await flush();
  expect(onUpdated.listeners.size).toBe(1);
  expect(onRemoved.listeners.size).toBe(1);
  view.dispatchEvent(new Event("pagehide"));
  expect(onUpdated.listeners.size).toBe(0);
  expect(onRemoved.listeners.size).toBe(0);
});

const titles = (root: FakeElement) =>
  rowsOf(root).map((row) => row.children[0].textContent);

test("a muted tab that stopped playing does not keep its row after unmuting", async () => {
  const { root, onUpdated } = setup([music], windows);
  await flush();
  const silent = { ...music, audible: false, mutedInfo: { muted: true } };
  onUpdated.emit(
    1,
    { mutedInfo: { muted: true } },
    { ...silent, audible: true },
  );
  onUpdated.emit(1, { audible: false }, silent);
  onUpdated.emit(
    1,
    { mutedInfo: { muted: false } },
    { ...silent, mutedInfo: { muted: false } },
  );
  expect(titles(root)).toEqual([]);
});

test.each([
  ["audible", "mutedInfo"],
  ["mutedInfo", "audible"],
])(
  "the list does not depend on the order of the %s and %s events",
  async (first, second) => {
    const { root, onUpdated } = setup([music], windows);
    await flush();
    const change: Record<string, unknown> = {
      audible: false,
      mutedInfo: { muted: true },
    };
    const end = { ...music, audible: false, mutedInfo: { muted: true } };
    onUpdated.emit(
      1,
      { [first]: change[first] },
      { ...music, [first]: change[first] },
    );
    onUpdated.emit(1, { [second]: change[second] }, end);
    expect(titles(root)).toEqual([]);
  },
);

test("a double click on the mute button mutes and then unmutes", async () => {
  const { root, update } = setup([music], windows);
  await flush();
  const [row] = rowsOf(root);
  await Promise.all([button(row, 0).click(), button(row, 0).click()]);
  expect(update.mock.calls).toEqual([
    [1, { muted: true }],
    [1, { muted: false }],
  ]);
});

test("a failed mute leaves the button as it was", async () => {
  const { root, update } = setup([music], windows);
  await flush();
  update.mockRejectedValueOnce(new Error("gone"));
  const [row] = rowsOf(root);
  await button(row, 0).click();
  expect(button(row, 0).getAttribute("aria-label")).toBe("Mute Music");
});

test("focus moves to a neighbouring row, then to the note", async () => {
  const { root, onRemoved } = setup([music, video], windows);
  await flush();
  const [first, second] = rowsOf(root);
  button(first, 1).focus();
  onRemoved.emit(1, {});
  expect(doc.activeElement).toBe(button(second, 1));
  onRemoved.emit(2, {});
  expect(doc.activeElement).toBe(root.children[0]);
  expect(root.children[0].tabIndex).toBe(-1);
});

test("changes that arrive during the first load beat its older result", async () => {
  const { root, onUpdated, onRemoved } = setup([music, video], windows);
  onUpdated.emit(1, { audible: false }, { ...music, audible: false });
  onRemoved.emit(2, {});
  await flush();
  expect(titles(root)).toEqual([]);
  expect(noteOf(root)).toBe("No tabs are playing sound.");
});
