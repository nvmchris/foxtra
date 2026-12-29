import { afterEach, expect } from "vitest";
import { unknownCalls } from "./fake-browser";

afterEach(() => {
  expect(unknownCalls.splice(0), "unknown browser APIs were used").toEqual([]);
});
