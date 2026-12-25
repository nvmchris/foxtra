import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { previewer } from "../src/sidebar/preview";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const setup = (limit = 2) => {
  const capture = vi.fn(async (id: number) => `picture ${id}`);
  const shown: (string | undefined)[] = [];
  const previews = previewer(capture, (picture) => shown.push(picture), 10, limit);
  const rest = async (id: number) => {
    previews.want(id);
    await vi.advanceTimersByTimeAsync(10);
  };
  return { capture, shown, previews, rest };
};

test("a picture is taken once, until the tab changes", async () => {
  const { capture, previews, rest, shown } = setup();
  await rest(1);
  await rest(1);
  expect(capture).toHaveBeenCalledTimes(1);
  expect(shown.at(-1)).toBe("picture 1");
  previews.forget(1);
  expect(shown.at(-1)).toBeUndefined();
  await rest(1);
  expect(capture).toHaveBeenCalledTimes(2);
});

test("only the last few pictures are kept", async () => {
  const { capture, rest } = setup();
  for (const id of [1, 2, 3, 1]) await rest(id);
  expect(capture).toHaveBeenCalledTimes(4);
});

test("nothing is captured or shown after the pointer left", async () => {
  const { capture, previews, shown } = setup();
  previews.want(1);
  previews.cancel();
  await vi.advanceTimersByTimeAsync(10);
  expect(capture).not.toHaveBeenCalled();

  let finish = (_picture: string) => {};
  capture.mockImplementationOnce(() => new Promise<string>((resolve) => (finish = resolve)));
  previews.want(2);
  await vi.advanceTimersByTimeAsync(10);
  previews.cancel();
  finish("late");
  await vi.advanceTimersByTimeAsync(0);
  expect(shown).not.toContain("late");
});
