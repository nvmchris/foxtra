import { afterEach, expect, test, vi } from "vitest";
import { nextIndex, normalTabs, searchTabs, showTab, tabSearch } from "../src/features/tab-search";
import { stubBrowser } from "./fake-browser";

type Tab = browser.tabs.Tab;
const tab = (id: number, windowId: number, title: string, url: string) =>
  ({ id, windowId, title, url }) as Tab;

afterEach(() => vi.unstubAllGlobals());

test("blank query finds nothing", () => {
  const tabs = [tab(1, 1, "GitHub", "https://github.com/")];
  expect(searchTabs(tabs, "")).toEqual([]);
  expect(searchTabs(tabs, "   ")).toEqual([]);
});

test("typo in the title still finds the tab", () => {
  const tabs = [
    tab(1, 1, "GitHub", "https://github.com/"),
    tab(2, 1, "Mail", "https://mail.example/"),
  ];
  expect(searchTabs(tabs, "gtihub").map((t) => t.id)).toEqual([1]);
});

test("the address is searched as well as the title", () => {
  const tabs = [tab(1, 1, "Untitled", "https://docs.example.org/guide")];
  expect(searchTabs(tabs, "guide").map((t) => t.id)).toEqual([1]);
});

test("at most 50 results are returned", () => {
  const tabs = Array.from({ length: 80 }, (_, i) => tab(i, 1, `News ${i}`, "https://n.example/"));
  expect(searchTabs(tabs, "news")).toHaveLength(50);
});

test("1000 tabs are searched within a generous time budget", () => {
  const tabs = Array.from({ length: 1000 }, (_, i) =>
    tab(i, 1, `Page ${i} of the site`, `https://site${i}.example.com/path/${i}`),
  );
  tabs.push(tab(5000, 1, "GitHub", "https://github.com/nvmchris/foxtra"));
  const start = performance.now();
  const found = searchTabs(tabs, "gtihub foxtra");
  expect(performance.now() - start).toBeLessThan(500);
  expect(found.map((t) => t.id)).toEqual([5000]);
});

test("private windows are left out of the tab list", async () => {
  stubBrowser({
    windows: {
      getAll: vi.fn(async () => [
        { id: 1, incognito: false },
        { id: 2, incognito: true },
      ]),
    },
    tabs: {
      query: vi.fn(async () => [
        tab(10, 1, "Normal", "https://a.example/"),
        tab(11, 2, "Secret", "https://b.example/"),
      ]),
    },
  });
  expect((await normalTabs()).map((t) => t.id)).toEqual([10]);
});

test("showing a tab activates it, then focuses its window", async () => {
  const calls: string[] = [];
  stubBrowser({
    tabs: { update: vi.fn(async (id: number) => calls.push(`tab ${id}`)) },
    windows: { update: vi.fn(async (id: number) => calls.push(`window ${id}`)) },
  });
  await showTab(tab(7, 3, "x", "https://x.example/"));
  expect(calls).toEqual(["tab 7", "window 3"]);
  expect(browser.tabs.update).toHaveBeenCalledWith(7, { active: true });
  expect(browser.windows.update).toHaveBeenCalledWith(3, { focused: true });
});

test("arrow keys move the highlight and wrap at both ends", () => {
  expect(nextIndex(0, 1, 3)).toBe(1);
  expect(nextIndex(2, 1, 3)).toBe(0);
  expect(nextIndex(0, -1, 3)).toBe(2);
  expect(nextIndex(-1, 1, 0)).toBe(-1);
});

/** Just enough of the DOM to drive the popup section. */
class FakeElement {
  children: FakeElement[] = [];
  textContent = "";
  value = "";
  private handlers = new Map<string, (event: unknown) => void>();
  constructor(readonly ownerDocument: { createElement(): FakeElement }) {}
  replaceChildren(...nodes: FakeElement[]) {
    this.children = nodes;
  }
  append(...nodes: FakeElement[]) {
    this.children.push(...nodes);
  }
  setAttribute() {}
  removeAttribute() {}
  scrollIntoView() {}
  addEventListener(type: string, handler: (event: unknown) => void) {
    this.handlers.set(type, handler);
  }
  fire(type: string, event: Record<string, unknown> = {}) {
    this.handlers.get(type)?.({ preventDefault() {}, ...event });
  }
}

function openPopup() {
  const open = [
    tab(1, 1, "Alpha", "https://a.example/"),
    tab(2, 1, "Beta one", "https://b.example/"),
    tab(3, 1, "Beta two", "https://c.example/"),
  ];
  const update = vi.fn(async (_id: number) => {});
  stubBrowser({
    windows: { getAll: async () => [{ id: 1, incognito: false }], update: async () => {} },
    tabs: { query: async () => [...open], update },
    permissions: { contains: async () => true },
    storage: { local: { get: async () => ({}), set: async () => {} } },
  });
  const doc = { createElement: (): FakeElement => new FakeElement(doc) };
  const root = new FakeElement(doc);
  tabSearch.popup?.section?.render(root as unknown as HTMLElement);
  const [, input, list, status] = root.children;
  const type = (value: string) => {
    input.value = value;
    input.fire("input");
  };
  const key = (name: string, isComposing = false) =>
    input.fire("keydown", { key: name, isComposing });
  const titles = () => list.children.map((item) => item.children[0].textContent);
  return { open, update, status, type, key, titles };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

test("keys that belong to input method composition are left alone", async () => {
  const { update, type, key } = openPopup();
  type("beta");
  await settle();
  key("ArrowDown", true);
  key("Enter", true);
  await settle();
  expect(update).not.toHaveBeenCalled();
  key("Enter");
  await settle();
  expect(update.mock.calls[0][0]).toBe(2);
});

test("Enter before the debounce ends uses the query as typed", async () => {
  const { update, type, key } = openPopup();
  type("alpha");
  await settle();
  type("beta");
  key("Enter");
  await settle();
  expect(update.mock.calls.map(([id]) => id)).toEqual([2]);
});

test("Enter before the tabs are loaded waits for them", async () => {
  const { update, type, key } = openPopup();
  type("beta");
  key("Enter");
  await settle();
  expect(update.mock.calls.map(([id]) => id)).toEqual([2]);
});

test("Enter keeps the result chosen with the arrows", async () => {
  const { update, type, key } = openPopup();
  type("beta");
  await settle();
  key("ArrowDown");
  key("Enter");
  await settle();
  expect(update.mock.calls.map(([id]) => id)).toEqual([3]);
});

test("a tab that closed in the meantime leaves the list after a failed switch", async () => {
  const { open, update, status, type, key, titles } = openPopup();
  type("beta");
  await settle();
  open.splice(1, 1);
  update.mockRejectedValueOnce(new Error("Invalid tab ID"));
  key("Enter");
  await settle();
  expect(titles()).toEqual(["Beta two"]);
  expect(status.textContent).toBe("Could not switch to that tab.");
});
