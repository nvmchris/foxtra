import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { migrations } from "../src/core/migrations";
import { setting } from "../src/core/settings";
import { downloadText } from "../src/options/download";
import { exportSection } from "../src/options/export-section";
import { fakeBrowser, fakeFeature } from "./fake-browser";

vi.mock("../src/options/download", () => ({ downloadText: vi.fn() }));

/** Only what exportSection uses; the project has no DOM library. */
class El {
  children: El[] = [];
  textContent = "";
  className = "";
  checked = false;
  click: () => unknown = () => {};
  constructor(readonly tag: string) {}
  append(...children: El[]) {
    this.children.push(...children);
  }
  replaceChildren(...children: El[]) {
    this.children = children;
  }
  setAttribute() {}
  addEventListener(_type: string, listener: () => unknown) {
    this.click = listener;
  }
  all(tag: string): El[] {
    return this.children.flatMap((c) => [...(c.tag === tag ? [c] : []), ...c.all(tag)]);
  }
}

const isString = (v: unknown) => typeof v === "string";
const reader = {
  ...fakeFeature("reader", {
    name: "Reader",
    settings: [
      {
        setting: setting("reader.words", "", isString),
        control: { type: "text", label: "Hidden words" },
      },
      {
        setting: setting<string[]>("reader.list", [], Array.isArray),
        control: { type: "list", label: "Skipped pages" },
      },
      {
        setting: setting("reader.size", 1, (v) => typeof v === "number"),
        control: { type: "number", label: "Font size" },
      },
    ],
  }),
  siteRules: true as const,
};
const plain = fakeFeature("plain");

let data: Record<string, unknown>;
let store: ReturnType<typeof fakeBrowser>["browser"]["storage"]["local"];

beforeEach(() => {
  store = fakeBrowser().browser.storage.local;
  data = store.data;
  vi.stubGlobal("document", { createElement: (tag: string) => new El(tag) });
  vi.mocked(downloadText).mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  migrations.length = 0;
});

const tick = () => new Promise((done) => setTimeout(done));

async function open() {
  const main = new El("main");
  exportSection(main as unknown as HTMLElement, [reader, plain]);
  const section = main.children[0];
  await tick();
  return {
    section,
    save: () => section.all("button")[0].click(),
    names: () => section.all("span").map((s) => s.textContent),
    boxes: () => section.all("input"),
    status: () => section.all("p").at(-1)?.textContent,
    file: () => JSON.parse(vi.mocked(downloadText).mock.calls[0][0]),
  };
}

describe("export section", () => {
  test("saves only the selection, declared settings and site rules of registered features", async () => {
    Object.assign(data, {
      "enabled:reader": true,
      "enabled:plain": false,
      "enabled:gone": true,
      "reader.words": "secret",
      "reader.size": 3,
      "reader.siteRules": { "example.com": "block" },
      "plain.siteRules": { "example.org": "block" },
      "gone.siteRules": { "example.org": "block" },
      "sessions.saved": [{ url: "https://example.net" }],
      "reader.notes": "my diary",
      "core.errors": [{ message: "x" }],
    });
    const page = await open();
    await page.save();
    expect(page.file().features).toEqual({ reader: true, plain: false });
    expect(page.file().settings).toEqual({
      "reader.words": "secret",
      "reader.size": 3,
      "reader.siteRules": { "example.com": "block" },
    });
    expect(page.file().extensionVersion).toBe("2.0.0");
    expect(Date.parse(page.file().exportedAt)).not.toBeNaN();
  });

  test("leaves out stored values that are not valid", async () => {
    Object.assign(data, { "reader.size": "https://example.com", "reader.siteRules": ["x"] });
    const page = await open();
    await page.save();
    expect(page.file().settings).toEqual({});
  });

  test("lists private-looking settings by readable name before saving", async () => {
    Object.assign(data, {
      "reader.words": "secret",
      "reader.list": ["diary"],
      "reader.size": 3,
      "reader.siteRules": { "example.com": "block" },
    });
    const page = await open();
    expect(page.names()).toEqual([
      "Reader: Hidden words",
      "Reader: Skipped pages",
      "Reader: Site rules",
    ]);
  });

  test("has the class of its style rule", async () => {
    expect((await open()).section.className).toBe("export");
  });

  test("states the schema version of the stored data", async () => {
    data["core.schemaVersion"] = 2;
    const page = await open();
    await page.save();
    expect(page.file().schemaVersion).toBe(2);
  });

  test("refuses while a migration is pending", async () => {
    migrations.push((d) => d);
    const page = await open();
    await page.save();
    expect(downloadText).not.toHaveBeenCalled();
    expect(page.status()).toMatch(/not been converted/);
  });

  test("lists again, keeping what was unchecked, if settings changed since the list", async () => {
    data["reader.words"] = "secret";
    const page = await open();
    page.boxes()[0].checked = false;
    data["reader.list"] = ["diary"]; // no change event yet
    await page.save();
    expect(downloadText).not.toHaveBeenCalled();
    expect(page.status()).toMatch(/list changed/);
    expect(page.boxes().map((b) => b.checked)).toEqual([false, true]);
    await page.save();
    expect(page.file().settings).toEqual({ "reader.list": ["diary"] });
  });

  test("keeps the list current while the page is open", async () => {
    const page = await open();
    await store.set({ "reader.words": "secret" });
    await tick();
    expect(page.names()).toEqual(["Reader: Hidden words"]);
  });

  test("says so if the settings cannot be read", async () => {
    const page = await open();
    store.get = () => Promise.reject(new Error("broken"));
    await page.save();
    expect(downloadText).not.toHaveBeenCalled();
    expect(page.status()).toMatch(/Could not export/);
  });
});
