import { expect, test, vi } from "vitest";
import { enabledEntries, renderEntries } from "../src/popup/render";
import { fakeFeature } from "./fake-browser";

/** Just enough of the DOM to check what renderEntries builds. */
class FakeElement {
  textContent = "";
  children: FakeElement[] = [];
  constructor(readonly tag: string) {}
  append(...nodes: FakeElement[]) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: FakeElement[]) {
    this.children = nodes;
  }
}
const doc = { createElement: (tag: string) => new FakeElement(tag) } as unknown as Document;
const text = (el: FakeElement): string[] => [el.textContent, ...el.children.flatMap(text)];

const status = (id: string, enabled: boolean) => ({
  id,
  enabled,
  active: enabled,
  missing: { permissions: [], origins: [] },
});

test("only enabled features are listed, in registry order", () => {
  const features = [fakeFeature("a", { name: "A" }), fakeFeature("b", { name: "B" })];
  const statuses = [status("a", false), status("b", true)];
  expect(enabledEntries(features, statuses).map((e) => e.name)).toEqual(["B"]);
});

test("a feature with no popup field has no section", () => {
  const features = [fakeFeature("a", { name: "A" })];
  expect(enabledEntries(features, [status("a", true)])[0].section).toBeUndefined();
});

test("a section that throws keeps the rest of the list", () => {
  const fine = {
    title: "Fine",
    render: (el: HTMLElement) => {
      el.textContent = "ok";
    },
  };
  const throwing = {
    title: "Broken",
    render: () => {
      throw new Error("boom");
    },
  };
  const fail = vi.fn();
  const root = new FakeElement("ul") as unknown as HTMLElement;
  renderEntries(
    root,
    [
      { name: "One", section: throwing },
      { name: "Two", section: fine },
    ],
    doc,
    fail,
  );
  const shown = text(root as unknown as FakeElement);
  expect(shown).toContain("Two");
  expect(shown).toContain("ok");
  expect(shown).toContain("This section could not be shown.");
  expect(shown).toContain("One");
  expect(fail).toHaveBeenCalledTimes(1);
});

test("section text is set as text, never as markup", () => {
  const root = new FakeElement("ul") as unknown as HTMLElement;
  renderEntries(
    root,
    [
      {
        name: "<img src=x>",
        section: {
          title: "<b>",
          render: (el) => {
            el.textContent = "<i>";
          },
        },
      },
    ],
    doc,
    () => {},
  );
  expect(text(root as unknown as FakeElement)).toEqual(["", "", "<img src=x>", "<b>", "<i>"]);
});
