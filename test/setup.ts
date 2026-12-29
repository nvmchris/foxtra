import { afterEach, expect } from "vitest";
import { fakeI18n, unknownCalls } from "./fake-browser";

// Texts need `browser.i18n` even where a test has no other use for the browser. Not a stub, so
// that `vi.unstubAllGlobals` comes back to it.
Object.assign(globalThis, { browser: { i18n: fakeI18n() } });

afterEach(() => {
  expect(unknownCalls.splice(0), "unknown browser APIs were used").toEqual([]);
});
