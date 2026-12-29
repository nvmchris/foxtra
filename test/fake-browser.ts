import { vi } from "vitest";
import type { Feature } from "../src/core/feature";
import messages from "../static/_locales/en/messages.json";

/** A browser event that tests can fire by hand. */
export class FakeEvent<A extends unknown[] = unknown[]> {
  listeners = new Set<(...args: A) => unknown>();
  addListener = (listener: (...args: A) => unknown) => {
    this.listeners.add(listener);
  };
  removeListener = (listener: (...args: A) => unknown) => {
    this.listeners.delete(listener);
  };
  /** Calls every listener and returns their results. */
  emit(...args: A) {
    return [...this.listeners].map((listener) => listener(...args));
  }
}

type Items = Record<string, unknown>;

/**
 * Names the code under test used but the stubbed `browser` lacks. `setup.ts` fails the test on
 * them, as the code may well swallow the thrown error.
 */
export const unknownCalls: string[] = [];

/** Fails on every name the fake does not have. */
function strict<T extends object>(
  target: T,
  path: string,
  cache = new WeakMap<object, object>(),
): T {
  const known = cache.get(target);
  if (known) return known as T;
  const proxy = new Proxy(target, {
    get(object, key) {
      if (typeof key === "symbol") return Reflect.get(object, key);
      if (!(key in object)) {
        unknownCalls.push(`${path}.${key}`);
        throw new Error(`Unknown API: ${path}.${key}`);
      }
      const value = Reflect.get(object, key);
      const namespace = value !== null && typeof value === "object";
      return namespace && !(value instanceof Map || value instanceof Set || Array.isArray(value))
        ? strict(value, `${path}.${key}`, cache)
        : value;
    },
  });
  cache.set(target, proxy);
  return proxy;
}

type Message = { message: string; placeholders?: Record<string, { content: string }> };

/** `browser.i18n` over the real English file. Fails on unknown keys and wrong value counts. */
export function fakeI18n() {
  return {
    getUILanguage: () => "en",
    getMessage(key: string, substitutions: string | string[] = []) {
      if (key === "@@bidi_dir") return "ltr";
      const entry = (messages as Record<string, Message>)[key];
      const values = [substitutions].flat();
      const placeholders = entry?.placeholders ?? {};
      if (!entry || values.length !== Object.keys(placeholders).length) {
        const problem = `i18n.getMessage(${key}, ${values.length} values)`;
        unknownCalls.push(problem);
        throw new Error(`Bad message request: ${problem}`);
      }
      return entry.message.replace(/\$(\$|[A-Za-z0-9_@]+\$)/g, (_, name: string) => {
        if (name === "$") return "$";
        const content = placeholders[name.slice(0, -1).toLowerCase()].content;
        return values[Number(content.slice(1)) - 1];
      });
    },
  };
}

/** Sets the global `browser` to `api`, failing on every name it does not have. */
export function stubBrowser(api: object) {
  (api as { i18n?: object }).i18n ??= fakeI18n();
  vi.stubGlobal("browser", strict(api, "browser"));
}

/** In-memory `storage` area that reports changes like Firefox does. */
function fakeArea(area: string, onChanged: FakeEvent<[Items, string]>) {
  const data: Items = {};
  const notify = (changes: Items) => {
    if (Object.keys(changes).length) onChanged.emit(changes, area);
  };
  return {
    data,
    async get(keys?: string | string[] | null) {
      const wanted = keys == null ? Object.keys(data) : [keys].flat();
      return structuredClone(
        Object.fromEntries(wanted.filter((key) => key in data).map((key) => [key, data[key]])),
      );
    },
    async set(items: Items) {
      const changes: Items = {};
      for (const [key, value] of Object.entries(structuredClone(items))) {
        changes[key] = { oldValue: data[key], newValue: value };
        data[key] = value;
      }
      notify(changes);
    },
    async remove(keys: string | string[]) {
      const changes: Items = {};
      for (const key of [keys].flat()) {
        if (!(key in data)) continue;
        changes[key] = { oldValue: data[key] };
        delete data[key];
      }
      notify(changes);
    },
  };
}

function fakePermissions() {
  const granted = new Set<string>();
  const onAdded = new FakeEvent<[]>();
  const onRemoved = new FakeEvent<[]>();
  type Request = { permissions?: string[]; origins?: string[] };
  const all = ({ permissions = [], origins = [] }: Request) => [...permissions, ...origins];
  const api = {
    granted,
    /** What the user will answer to the next permission prompt. */
    answer: true,
    onAdded,
    onRemoved,
    contains: async (request: Request) => all(request).every((name) => granted.has(name)),
    async getAll() {
      const names = [...granted];
      const isOrigin = (name: string) => name.includes("/") || name.startsWith("<");
      return {
        permissions: names.filter((name) => !isOrigin(name)),
        origins: names.filter(isOrigin),
      };
    },
    async request(request: Request) {
      if (api.answer) {
        for (const name of all(request)) granted.add(name);
        onAdded.emit();
      }
      return api.answer;
    },
    /** As if the user removed it in the add-ons manager. */
    revoke(name: string) {
      granted.delete(name);
      onRemoved.emit();
    },
  };
  return api;
}

/** As strict as Firefox about ids. */
function fakeScripting() {
  const scripts = new Map<string, { id: string }>();
  const check = (list: { id: string }[], known: boolean) => {
    for (const { id } of list) {
      if (scripts.has(id) !== known) throw new Error(`${known ? "Unknown" : "Duplicate"} id ${id}`);
    }
  };
  return {
    scripts,
    executeScript: vi.fn(async (_injection: { target: { tabId: number } }) => []),
    getRegisteredContentScripts: async () => structuredClone([...scripts.values()]),
    async registerContentScripts(list: { id: string }[]) {
      check(list, false);
      for (const script of list) scripts.set(script.id, script);
    },
    async updateContentScripts(list: { id: string }[]) {
      check(list, true);
      for (const script of list) scripts.set(script.id, { ...scripts.get(script.id), ...script });
    },
    async unregisterContentScripts({ ids }: { ids: string[] }) {
      check(
        ids.map((id) => ({ id })),
        true,
      );
      for (const id of ids) scripts.delete(id);
    },
  };
}

/** Menus outlive the background page, and, like Firefox, refuse a second item with the same id. */
function fakeMenus() {
  const items = new Map<string, Record<string, unknown>>();
  return {
    items,
    ACTION_MENU_TOP_LEVEL_LIMIT: 6,
    onClicked: new FakeEvent<[{ menuItemId: string }]>(),
    create: vi.fn((props: { id: string }) => {
      if (items.has(props.id)) throw new Error(`Duplicate id ${props.id}`);
      items.set(props.id, structuredClone(props));
      return props.id;
    }),
    removeAll: vi.fn(async () => {
      items.clear();
    }),
    /** Takes the children along, like Firefox. */
    async remove(id: string) {
      if (!items.delete(id)) throw new Error(`Cannot find menu item with id ${id}`);
      for (const [child, props] of items) if (props.parentId === id) items.delete(child);
    },
  };
}

type Alarm = { name: string; scheduledTime: number; periodInMinutes?: number };

/** Alarms outlive the background page, so `restart` keeps them. */
function fakeAlarms() {
  const all = new Map<string, Alarm>();
  return {
    all,
    onAlarm: new FakeEvent<[Alarm]>(),
    create: vi.fn(
      (
        name: string,
        info: { when?: number; delayInMinutes?: number; periodInMinutes?: number },
      ) => {
        const delay = info.delayInMinutes ?? info.periodInMinutes ?? 0;
        const scheduledTime = info.when ?? Date.now() + delay * 60_000;
        all.set(name, { name, scheduledTime, periodInMinutes: info.periodInMinutes });
      },
    ),
    get: async (name: string) => all.get(name),
    getAll: async () => [...all.values()],
    clear: async (name: string) => all.delete(name),
  };
}

/**
 * Sets the global `browser`, strict like `stubBrowser`. `restart()` drops all listeners but keeps stored data,
 * like a suspended and woken background page.
 */
export function fakeBrowser() {
  const onChanged = new FakeEvent<[Items, string]>();
  const local = fakeArea("local", onChanged);
  const session = fakeArea("session", onChanged);
  const sync = fakeArea("sync", onChanged);
  /** Rejects like Firefox does without a managed storage manifest. */
  const managed = {
    get: async (_keys?: string[]): Promise<Items> => {
      throw new Error("Managed storage manifest not found");
    },
  };
  const permissions = fakePermissions();
  const onMessage = new FakeEvent<[unknown, unknown]>();
  const runtime = {
    onStartup: new FakeEvent<[]>(),
    onInstalled: new FakeEvent<[{ reason: string; previousVersion?: string }]>(),
    getManifest: () => ({ version: "2.0.0" }),
    getPlatformInfo: async () => ({ os: "linux", arch: "x86-64" }),
    onMessage,
    /** Who `sendMessage` claims to be. */
    sender: {} as { tab?: { id: number } },
    /** Delivers to the listeners, copying like the real thing. */
    async sendMessage(message: unknown) {
      const [answer] = onMessage.emit(structuredClone(message), runtime.sender);
      return structuredClone(await answer);
    },
  };
  type Tab = { id: number; windowId?: number; groupId?: number };
  let nextGroupId = 100;
  const tabs = {
    /** The open tabs. Tests may replace them. */
    rows: [{ id: 1 }] as Tab[],
    onCreated: new FakeEvent<[Tab]>(),
    onUpdated: new FakeEvent<[number, object, Tab]>(),
    query: async ({ windowId }: { windowId?: number; discarded?: boolean } = {}) =>
      structuredClone(tabs.rows.filter((t) => windowId === undefined || t.windowId === windowId)),
    /** Rejects as a whole for a closed tab or a gone group, like Firefox. */
    async group({ tabIds, groupId }: { tabIds: number[]; groupId?: number }) {
      const members = tabIds.map((id) => {
        const tab = tabs.rows.find((t) => t.id === id);
        if (!tab) throw new Error(`Invalid tab ID: ${id}`);
        return tab;
      });
      if (groupId !== undefined && !tabs.rows.some((t) => t.groupId === groupId)) {
        throw new Error(`No group with id: ${groupId}`);
      }
      const id = groupId ?? nextGroupId++;
      for (const tab of members) tab.groupId = id;
      return id;
    },
    sendMessage: vi.fn(async (_tabId: number, _message: unknown) => {}),
  };
  const alarms = fakeAlarms();
  const browser = {
    alarms,
    menus: fakeMenus(),
    permissions,
    storage: { local, session, sync, managed, onChanged },
    runtime,
    scripting: fakeScripting(),
    tabs,
  };
  const restart = () => {
    onChanged.listeners.clear();
    permissions.onAdded.listeners.clear();
    permissions.onRemoved.listeners.clear();
    runtime.onStartup.listeners.clear();
    runtime.onInstalled.listeners.clear();
    onMessage.listeners.clear();
    tabs.onCreated.listeners.clear();
    tabs.onUpdated.listeners.clear();
    alarms.onAlarm.listeners.clear();
    browser.menus.onClicked.listeners.clear();
  };
  stubBrowser(browser);
  return { browser, restart };
}

/** A feature that does nothing, with the given parts replaced. */
export function fakeFeature(id: string, parts: Partial<Feature> = {}): Feature {
  return {
    id,
    name: id,
    description: `The ${id} feature`,
    category: "tabs",
    start: () => {},
    stop: () => {},
    ...parts,
  };
}

export type StripTab = {
  id: number;
  windowId: number;
  active: boolean;
  pinned: boolean;
  groupId: number;
  lastAccessed?: number;
};

/**
 * One window's tab strip, moving and ungrouping like Firefox 140: `move` takes the final index
 * and the moved tab joins the group of the tab that was at that index, even at a group's edge.
 */
export function fakeTabStrip(strip: StripTab[]) {
  const onCreated = new FakeEvent<[StripTab & { index: number }]>();
  const convert = (tab: StripTab) => ({ ...tab, index: strip.indexOf(tab) });
  const find = (id: number) => {
    const tab = strip.find((t) => t.id === id);
    if (!tab) throw new Error(`Invalid tab ID: ${id}`);
    return tab;
  };
  const put = (tab: StripTab, index: number) => {
    strip.splice(strip.indexOf(tab), 1);
    strip.splice(index, 0, tab);
  };
  return {
    strip,
    onCreated,
    convert,
    query: async () => strip.map(convert),
    get: async (id: number) => convert(find(id)),
    async move(id: number, { index }: { index: number }) {
      const tab = find(id);
      const to = index === -1 ? strip.length - 1 : Math.min(index, strip.length - 1);
      const pinned = strip.filter((t) => t.pinned).length;
      if (tab.pinned ? to > pinned : to < pinned) return [];
      if (to !== strip.indexOf(tab)) {
        tab.groupId = strip[to].groupId;
        put(tab, to);
      }
      return [convert(tab)];
    },
    async ungroup(id: number) {
      const tab = find(id);
      const group = tab.groupId;
      if (group === -1) return;
      const members = strip.filter((t) => t.groupId === group);
      // Before the group if the tab leads it, after it otherwise.
      const to = strip.indexOf(members[0]) + (members[0] === tab ? 0 : members.length - 1);
      tab.groupId = -1;
      put(tab, to);
    },
  };
}
