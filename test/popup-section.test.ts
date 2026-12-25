import { beforeEach, expect, test, vi } from "vitest";
import { showSite } from "../src/popup/site-section";
import { fakeBrowser, fakeFeature } from "./fake-browser";

/** Just enough of the DOM for the site section. */
class FakeElement {
  textContent = "";
  type = "";
  checked = false;
  change: () => unknown = () => {};
  append() {}
  replaceChildren() {}
  addEventListener(_type: string, listener: () => unknown) {
    this.change = listener;
  }
}

/** Web Locks, which Node has only from version 24: one holder per name, in order. */
function fakeLocks() {
  const tails = new Map<string, Promise<unknown>>();
  return {
    request(name: string, run: () => unknown) {
      const result = (tails.get(name) ?? Promise.resolve()).then(run);
      tails.set(
        name,
        result.catch(() => {}),
      );
      return result;
    },
  };
}

let browser: ReturnType<typeof fakeBrowser>["browser"];
beforeEach(() => {
  browser = fakeBrowser().browser;
  browser.tabs.query = async () => [{ id: 1, url: "https://a.example.com/page" }];
  vi.stubGlobal("navigator", { locks: fakeLocks() });
});

async function open(...on: Parameters<typeof showSite>[0]) {
  const info = new FakeElement();
  const parts: Record<string, FakeElement> = {
    "#site-info": info,
    "#site-toggles": new FakeElement(),
  };
  const created: FakeElement[] = [];
  await showSite(on, {
    querySelector: (id: string) => parts[id],
    createElement: () => {
      const el = new FakeElement();
      created.push(el);
      return el;
    },
  } as unknown as Document);
  return { info, boxes: created.filter((el) => el.type === "checkbox") };
}

/** Clicks a checkbox and waits for the save. */
function flip(box: FakeElement) {
  box.checked = !box.checked;
  return box.change();
}

const ruled = fakeFeature("ruled", { siteRules: true });
const stored = () => browser.storage.local.data["ruled.siteRules"];

test("only features that check site rules get a switch", async () => {
  const { boxes } = await open(fakeFeature("plain"), ruled);
  expect(boxes).toHaveLength(1);
});

test("without such a feature the popup says why there are no switches", async () => {
  const { info, boxes } = await open(fakeFeature("plain"));
  expect(boxes).toHaveLength(0);
  expect(info.textContent).toContain("a.example.com");
  expect(info.textContent).toContain("has site settings");
});

test("off stores a block rule and on again removes it", async () => {
  const { boxes } = await open(ruled);
  await flip(boxes[0]);
  expect(stored()).toEqual({ "a.example.com": "block" });
  await flip(boxes[0]);
  expect(stored()).toEqual({});
});

test("on under a blocked parent domain keeps an allow rule", async () => {
  await browser.storage.local.set({ "ruled.siteRules": { "example.com": "block" } });
  const { boxes } = await open(ruled);
  expect(boxes[0].checked).toBe(false);
  await flip(boxes[0]);
  expect(stored()).toEqual({ "example.com": "block", "a.example.com": "allow" });
});

test("a save waits for another write of the same rules", async () => {
  const { boxes } = await open(ruled);
  // Stands for another writer: reads, takes its time, writes.
  const other = navigator.locks.request("ruled.siteRules", async () => {
    const { "ruled.siteRules": rules = {} } = await browser.storage.local.get("ruled.siteRules");
    await new Promise((resolve) => setTimeout(resolve, 10));
    await browser.storage.local.set({
      "ruled.siteRules": { ...(rules as object), "other.org": "block" },
    });
  });
  await Promise.all([other, flip(boxes[0])]);
  expect(stored()).toEqual({ "other.org": "block", "a.example.com": "block" });
});

test("a failed save puts the box back and says so", async () => {
  const { info, boxes } = await open(ruled);
  browser.storage.local.set = async () => {
    throw new Error("full");
  };
  await flip(boxes[0]);
  expect(boxes[0].checked).toBe(true);
  expect(info.textContent).toBe("Could not save this site setting.");
});

test("after a failed save the box still matches what the next switch stored", async () => {
  const { boxes } = await open(ruled);
  const set = browser.storage.local.set;
  let failed = false;
  browser.storage.local.set = async (items) => {
    if (!failed && "ruled.siteRules" in items) {
      failed = true;
      throw new Error("full");
    }
    await set(items);
  };
  await Promise.all([flip(boxes[0]), flip(boxes[0])]);
  expect(stored()).toEqual({});
  expect(boxes[0].checked).toBe(true);
});
