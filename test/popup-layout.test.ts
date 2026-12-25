import { expect, test } from "vitest";
import { getSetting, setSetting } from "../src/core/settings";
import { keyOf, ordered, popupLayout, toLayout } from "../src/popup/layout";
import { arrangeEntries, type Entry } from "../src/popup/render";
import { fakeBrowser } from "./fake-browser";

const item = (key: string) => ({ key });
const keys = (items: { key: string }[]) => items.map((i) => i.key);
const ok = { ok: true as const };
const entry = (id: string, actionIds: string[]): Entry => ({
  id,
  name: id,
  actions: actionIds.map((actionId) => ({
    action: { id: actionId, label: actionId, run: () => {} },
    availability: ok,
  })),
});

test("saved order wins, unknown keys are ignored, new items go to the end in their given order", () => {
  const items = [item("a"), item("b"), item("c"), item("d")];
  const layout = { order: ["c", "gone", "a"], hidden: [] };
  expect(keys(ordered(items, layout))).toEqual(["c", "a", "b", "d"]);
});

test("with no saved order the given order is kept", () => {
  const items = [item("a"), item("b")];
  expect(keys(ordered(items, { order: [], hidden: [] }))).toEqual(["a", "b"]);
});

test("hidden actions are left out of the popup but kept in the editor rows", () => {
  const entries = [entry("f", ["x", "y", "z"])];
  const layout = { order: ["f/z", "f/x", "f/y"], hidden: ["f/x"] };
  const [shown] = arrangeEntries(entries, layout);
  expect(shown.actions.map((row) => row.action.id)).toEqual(["z", "y"]);
});

test("saving keeps the places of actions that are not on screen right now", () => {
  const rows = [
    { key: "f/y", label: "y", hidden: false },
    { key: "f/x", label: "x", hidden: true },
  ];
  const previous = { order: ["f/x", "g/off", "f/y"], hidden: ["g/off"] };
  expect(toLayout(rows, previous)).toEqual({
    order: ["f/y", "f/x", "g/off"],
    hidden: ["f/x", "g/off"],
  });
});

test("keys join feature and action so that equal action ids in two features do not clash", () => {
  expect(keyOf("a", "x")).not.toBe(keyOf("b", "x"));
});

test("a stored layout that is not in the right shape falls back to the default", async () => {
  const fake = fakeBrowser();
  await fake.browser.storage.local.set({ "popup.layout": { order: "nope", hidden: [] } });
  expect(await getSetting(popupLayout)).toEqual({ order: [], hidden: [] });
  await setSetting(popupLayout, { order: ["f/x"], hidden: [] });
  expect(await getSetting(popupLayout)).toEqual({ order: ["f/x"], hidden: [] });
});

test("moving an action above another feature's action moves that feature up", () => {
  const entries = [entry("a", ["x"]), entry("b", ["x"])];
  const ids = (order: string[]) => arrangeEntries(entries, { order, hidden: [] }).map((e) => e.id);
  expect(ids(["b/x", "a/x"])).toEqual(["b", "a"]);
  expect(ids([])).toEqual(["a", "b"]);
});
