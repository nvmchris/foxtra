import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { setEnabled } from "../src/core/state";
import { focusRule, tabsFocusAfterClose } from "../src/features/tabs-focus-after-close";
import { FakeEvent, fakeBrowser } from "./fake-browser";

interface Row {
  id: number;
  windowId: number;
  index: number;
  active: boolean;
  openerTabId?: number;
  lastAccessed: number;
  successorTabId: number;
}

const row = (id: number, index: number, extra: Partial<Row> = {}): Row => ({
  id,
  windowId: 10,
  index,
  active: false,
  lastAccessed: id,
  successorTabId: -1,
  ...extra,
});

let fake: ReturnType<typeof fakeBrowser>;
let rows: Row[];
let onRemoved: FakeEvent<[number, { windowId: number; isWindowClosing: boolean }]>;
const successorOf = (id: number) => rows.find((r) => r.id === id)?.successorTabId;

beforeEach(() => {
  fake = fakeBrowser();
  // Window 10: 1 2 3 4, with 3 active and opened from 1.
  rows = [row(1, 0), row(2, 1), row(3, 2, { active: true, openerTabId: 1 }), row(4, 3)];
  onRemoved = new FakeEvent();
  Object.assign(fake.browser.tabs, {
    onRemoved,
    onActivated: new FakeEvent(),
    onMoved: new FakeEvent(),
    onAttached: new FakeEvent(),
    onDetached: new FakeEvent(),
    query: vi.fn(async ({ windowId }: { windowId?: number } = {}) =>
      structuredClone(rows.filter((r) => windowId === undefined || r.windowId === windowId)),
    ),
    update: vi.fn(async (id: number, change: Partial<Row>) => {
      Object.assign(rows.find((r) => r.id === id) as Row, change);
    }),
  });
});

async function run(rule: string) {
  await fake.browser.storage.local.set({ [focusRule.key]: rule });
  await setEnabled(tabsFocusAfterClose.id, true);
  const runtime = boot([tabsFocusAfterClose]);
  await runtime.settled();
  return runtime;
}

test.each([
  ["left", 2],
  ["right", 4],
  ["opener", 1],
  ["last-used", 4],
])("the rule %s names the successor of the active tab", async (rule, expected) => {
  await run(rule);
  expect(successorOf(3)).toBe(expected);
});

test("a closed neighbour is replaced, even while a query still lists it", async () => {
  await run("right");
  await Promise.all(onRemoved.emit(4, { windowId: 10, isWindowClosing: false }));
  expect(successorOf(3)).toBe(2);
});

test("without an opener Firefox decides", async () => {
  rows[2].openerTabId = undefined;
  await run("opener");
  expect(successorOf(3)).toBe(-1);
});

test("switching off takes the successor back", async () => {
  const runtime = await run("left");
  await setEnabled(tabsFocusAfterClose.id, false);
  await runtime.settled();
  await vi.waitFor(() => expect(successorOf(3)).toBe(-1));
});
