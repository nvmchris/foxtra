import { expect, test } from "vitest";
import { logicalKey } from "../src/shared/direction";

test("left and right swap in a right-to-left layout only", () => {
  expect(logicalKey("ArrowLeft", true)).toBe("ArrowRight");
  expect(logicalKey("ArrowRight", true)).toBe("ArrowLeft");
  expect(logicalKey("ArrowUp", true)).toBe("ArrowUp");
  expect(logicalKey("ArrowLeft", false)).toBe("ArrowLeft");
});
