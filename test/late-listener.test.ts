import { beforeEach, expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { on } from "../src/core/feature";
import { setEnabled } from "../src/core/state";
import { FakeEvent, fakeBrowser, fakeFeature } from "./fake-browser";

let fake: ReturnType<typeof fakeBrowser>;
beforeEach(() => {
  fake = fakeBrowser();
});

/** An API that only exists once its permission is granted. */
function gated() {
  let event: FakeEvent | undefined;
  return {
    feature: fakeFeature("a", { listeners: [on(() => event, vi.fn())] }),
    grant: () => {
      event = new FakeEvent();
    },
  };
}

test("schedules a fresh start if a listener could only be added late", async () => {
  const { feature, grant } = gated();
  const runtime = boot([feature]);
  await runtime.settled();
  grant();
  await setEnabled("a", true);
  await vi.waitFor(() => expect([...fake.browser.alarms.all.keys()]).toEqual(["core:prime"]));

  // The next wake-up registers it at once, so the alarm is no longer needed.
  fake.restart();
  await boot([feature]).settled();
  expect([...fake.browser.alarms.all.keys()]).toEqual([]);
});

test("needs no fresh start if the listener was added at startup", async () => {
  const { feature, grant } = gated();
  grant();
  await setEnabled("a", true);
  await boot([feature]).settled();
  expect([...fake.browser.alarms.all.keys()]).toEqual([]);
});
