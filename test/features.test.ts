import { expect, test, vi } from "vitest";
import { startFeatures } from "../src/features";

test("starts enabled features and survives a failing one", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const off = vi.fn();
  const started = await startFeatures(
    [
      {
        id: "broken",
        start: () => {
          throw new Error("boom");
        },
      },
      { id: "off", start: off },
      { id: "ok", start: () => {} },
    ],
    new Set(["broken", "ok"]),
  );
  expect(started).toEqual(["ok"]);
  expect(off).not.toHaveBeenCalled();
});
