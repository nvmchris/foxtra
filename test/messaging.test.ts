import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { type MessageType, send } from "../src/core/messaging";
import { setEnabled } from "../src/core/state";
import { fakeBrowser, fakeFeature } from "./fake-browser";

declare module "../src/core/messaging" {
  interface Messages {
    "test/double": (data: number) => number;
    "test/fail": (data: null) => void;
  }
}

beforeEach(() => {
  fakeBrowser();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const feature = fakeFeature("test", {
  messages: {
    "test/double": (n) => n * 2,
    "test/fail": () => {
      throw new Error("broke");
    },
  },
});

test("answers typed messages and passes errors to the sender", async () => {
  await setEnabled("test", true);
  boot([feature]);
  expect(await send("test/double", 21)).toBe(42);
  await expect(send("test/fail", null)).rejects.toThrow("broke");
});

test("rejects unknown messages, also inherited names", async () => {
  boot([feature]);
  for (const type of ["test/nope", "toString"]) {
    await expect(send(type as MessageType, undefined as never)).rejects.toThrow("Unknown message");
  }
  expect(await browser.runtime.sendMessage("junk")).toMatchObject({ ok: false });
});

test("rejects messages of a feature that is off", async () => {
  boot([feature]);
  await expect(send("test/double", 1)).rejects.toThrow('Feature "test" is off');
});

// Never runs: these lines only have to fail to compile.
// biome-ignore lint/correctness/noUnusedVariables: checked by tsc.
function typeErrors() {
  // @ts-expect-error unknown name
  send("test/other", 1);
  // @ts-expect-error wrong payload
  send("test/double", "1");
}
