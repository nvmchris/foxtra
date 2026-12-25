import { expect, test, vi } from "vitest";
import { replaceItems } from "../src/options/ui";

test("focus moves to the matching button of the new list", () => {
  const button = (label: string) => ({ getAttribute: () => label, focus: vi.fn() });
  let buttons = [button("Delete B")];
  const list = {
    contains: () => true,
    replaceChildren: (...next: typeof buttons) => {
      buttons = next;
    },
    querySelectorAll: () => buttons,
  };
  vi.stubGlobal("document", { activeElement: buttons[0] });
  const fresh = [button("Delete A"), button("Delete B")];
  replaceItems(list as never, fresh as never);
  expect(fresh[1].focus).toHaveBeenCalled();
});
