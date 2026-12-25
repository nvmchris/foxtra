import { expect, test } from "vitest";
import { type TabInfo, TabListModel } from "../src/sidebar/model";
import { keyTarget, planMove, type Where } from "../src/sidebar/move";

const tab = (id: number, index: number, pinned = false): TabInfo => ({
  id,
  index,
  pinned,
  active: false,
  audible: false,
  title: `${id}`,
  url: "",
});
// 1 > (2 > 3), 4, 5 > 6
const build = () => {
  const model = new TabListModel();
  model.load(
    [1, 2, 3, 4, 5, 6].map((id, at) => tab(id, at)),
    new Map([
      [2, 1],
      [3, 2],
      [6, 5],
    ]),
  );
  return model;
};

/** Runs a plan on the model and returns the tree as [id, depth]. */
function run(ids: number[], target: number, where: Where) {
  const model = build();
  const plan = planMove(model.view(), model.ids(), ids, target, where);
  if (!plan) return undefined;
  for (const id of plan.roots) model.setParent(id, plan.parentId);
  for (const { id, index } of plan.moves) model.move(id, index);
  return model
    .view()
    .map((row) => `${row.id}:${row.depth}`)
    .join(" ");
}

test("a branch moves whole, inside and between branches", () => {
  expect(run([2], 5, "inside")).toBe("1:0 4:0 5:0 6:1 2:1 3:2");
  expect(run([2], 4, "after")).toBe("1:0 4:0 2:0 3:1 5:0 6:1");
  expect(run([5], 2, "before")).toBe("1:0 5:1 6:2 2:1 3:2 4:0");
  expect(run([4], 1, "before")).toBe("4:0 1:0 2:1 3:2 5:0 6:1");
  expect(run([1], 4, "after")).toBe("4:0 1:0 2:1 3:2 5:0 6:1");
  expect(run([4, 6], 3, "inside")).toBe("1:0 2:1 3:2 4:3 6:3 5:0");
});

test("a branch cannot go into itself or across the pinned boundary", () => {
  expect(run([1], 3, "inside")).toBeUndefined();
  const model = build();
  model.add(tab(9, 0, true));
  expect(planMove(model.view(), model.ids(), [9], 4, "before")).toBeUndefined();
});

test("Alt+Arrow picks a sibling or the parent", () => {
  const view = build().view();
  expect(keyTarget(view, [4], 4, "ArrowUp")).toEqual([1, "before"]);
  expect(keyTarget(view, [4], 4, "ArrowDown")).toEqual([5, "after"]);
  expect(keyTarget(view, [4], 4, "ArrowRight")).toEqual([1, "inside"]);
  expect(keyTarget(view, [3], 3, "ArrowLeft")).toEqual([2, "after"]);
  expect(keyTarget(view, [1], 1, "ArrowUp")).toBeUndefined();
  expect(keyTarget(view, [1], 1, "ArrowLeft")).toBeUndefined();
});

const group = { title: "Work", color: "blue", collapsed: false };

test("a group gets a header, keeps its tree apart and follows the native collapse state", () => {
  const model = new TabListModel();
  model.load(
    [
      { ...tab(1, 0), groupId: -1 },
      { ...tab(2, 1), groupId: 7 },
      { ...tab(3, 2), groupId: 7 },
    ],
    new Map([
      [2, 1],
      [3, 2],
    ]),
  );
  model.setGroups(new Map([[7, group]]));
  const shape = () =>
    model.view().map((row) => `${row.id}:${row.depth}${row.hidden ? " hidden" : ""}`);
  // Tab 2 cannot be a child of tab 1, which is outside its group. -9 is the header of group 7.
  expect(shape()).toEqual(["1:0", "-9:0", "2:1", "3:2"]);
  expect(planMove(model.view(), model.ids(), [1], 2, "after")?.groupId).toBe(7);
  expect(planMove(model.view(), model.ids(), [1], -9, "before")).toBeUndefined();
  // Alt+Down from outside moves a tab into the group.
  expect(keyTarget(model.view(), [1], 1, "ArrowDown")).toEqual([2, "after"]);

  model.setGroups(new Map([[7, { ...group, collapsed: true }]]));
  expect(shape()).toEqual(["1:0", "-9:0", "2:1 hidden", "3:2 hidden"]);
  model.search({ text: "3", audible: false, pinned: false });
  expect(shape()).toEqual(["1:0 hidden", "-9:0", "2:1 hidden", "3:2"]);
});
