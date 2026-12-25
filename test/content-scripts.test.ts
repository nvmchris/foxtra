import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { onFeatureStopped } from "../src/core/content";
import { registerScripts } from "../src/core/content-scripts";
import { setEnabled } from "../src/core/state";
import { FakeEvent, fakeBrowser, fakeFeature } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
beforeEach(() => {
  fake = fakeBrowser();
});

const script = (name: string) => ({ name, matches: ["<all_urls>"], js: [`features/${name}.js`] });
const ids = () => [...fake.browser.scripting.scripts.keys()];
const feature = fakeFeature("a", { start: () => registerScripts("a", [script("x")]) });

test("registers on start, removes on stop and tells open tabs", async () => {
  const runtime = boot([feature]);
  await setEnabled("a", true);
  await vi.waitFor(() => expect(ids()).toEqual(["a:x"]));
  await setEnabled("a", false);
  await vi.waitFor(() =>
    expect(fake.browser.tabs.sendMessage).toHaveBeenCalledWith(1, {
      type: "core/stopped",
      id: "a",
    }),
  );
  await runtime.settled();
  expect(ids()).toEqual([]);
});

test("replaces the registered set without duplicate errors", async () => {
  await registerScripts("a", [script("x"), script("y")]);
  await registerScripts("a-b", [script("x")]);
  await registerScripts("a", [script("y"), script("z")]);
  expect(ids()).toEqual(["a:y", "a-b:x", "a:z"]);
});

test("removes registrations left over from before a wake-up", async () => {
  await registerScripts("a", [script("x")]);
  await boot([feature]).settled();
  expect(ids()).toEqual([]);
});

test("a content script cleans up once, only for its own feature", () => {
  const onMessage = new FakeEvent<[unknown]>();
  vi.stubGlobal("browser", { runtime: { onMessage } });
  const cleanup = vi.fn();
  onFeatureStopped("a", cleanup);
  onMessage.emit({ type: "core/stopped", id: "b" });
  expect(cleanup).not.toHaveBeenCalled();
  onMessage.emit({ type: "core/stopped", id: "a" });
  onMessage.emit({ type: "core/stopped", id: "a" });
  expect(cleanup).toHaveBeenCalledOnce();
});
