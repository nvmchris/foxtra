import { afterEach, describe, expect, test, vi } from "vitest";
import { setEnabled } from "../src/core/state";
import {
  buildReport,
  type ReportInput,
  readReport,
  redact,
  reportText,
} from "../src/options/diagnostics";
import { fakeBrowser, fakeFeature } from "./fake-browser";

const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const SECRETS = [
  "https://bank.example/login?token=abc",
  "news.example.org",
  "me@example.com",
  "/home/alice/notes",
];

function input(parts: Partial<ReportInput> = {}): ReportInput {
  return {
    extension: "1.2.3",
    userAgent: FIREFOX,
    platform: { os: "linux", arch: "x86-64" },
    safeMode: false,
    permissions: ["storage", "tabs"],
    origins: [],
    features: [fakeFeature("a", { name: "Alpha" }), fakeFeature("b", { name: "Beta" })],
    statuses: [
      { id: "a", enabled: true, active: true, missing: { permissions: [], origins: [] } },
      { id: "b", enabled: false, active: false, missing: { permissions: [], origins: [] } },
    ],
    errors: [],
    ...parts,
  };
}

const error = (action: string, extra: object = {}) => ({
  feature: "a",
  time: 1,
  name: "TypeError",
  action,
  ...extra,
});

describe("redact", () => {
  test("replaces URLs, host names, emails and paths", () => {
    const out = redact(SECRETS.join(" | "));
    for (const secret of SECRETS) expect(out).not.toContain(secret);
    expect(out).toContain("<url>");
    expect(out).toContain("<host>");
    expect(out).toContain("<email>");
    expect(out).toContain("<path>");
  });

  test("leaves plain fixed text alone", () => {
    expect(redact("options page: read the state")).toBe("options page: read the state");
  });
});

describe("buildReport", () => {
  test("contains the version, Firefox version, platform and enabled features", () => {
    const report = buildReport(input());
    expect(report).toMatchObject({
      extension: "1.2.3",
      firefox: "140",
      platform: { os: "linux", arch: "x86-64" },
      safeMode: false,
      permissions: ["storage", "tabs"],
      hosts: 0,
      features: [{ id: "a", name: "Alpha", running: true }],
    });
  });

  test("reports unknown Firefox version and an enabled feature that is not running", () => {
    const report = buildReport(
      input({
        userAgent: "something else",
        statuses: [
          { id: "a", enabled: true, active: false, missing: { permissions: [], origins: [] } },
        ],
      }),
    );
    expect(report.firefox).toBe("unknown");
    expect(report.features[0]).toEqual({ id: "a", name: "Alpha", running: false });
  });

  test("reports granted host access only as all sites or a count", () => {
    expect(
      buildReport(input({ origins: ["https://bank.example/*", "https://news.example.org/*"] }))
        .hosts,
    ).toBe(2);
    expect(buildReport(input({ origins: ["https://bank.example/*", "<all_urls>"] })).hosts).toBe(
      "all sites",
    );
  });

  test("drops error entries whose message holds a URL, host, email or path", () => {
    const report = buildReport(
      input({
        errors: [
          error("reading https://bank.example/login failed"),
          error("news.example.org did not answer"),
          error("mail me@example.com"),
          error("could not open /home/alice/notes"),
          error("options page: read the state"),
        ],
      }),
    );
    expect(report.errors.map((e) => e.message)).toEqual(["options page: read the state"]);
  });

  test("keeps an error without a message and truncates long messages", () => {
    const report = buildReport(input({ errors: [error(""), error("x".repeat(200))] }));
    expect(report.errors[0]?.message).toBe("");
    expect(report.errors[1]?.message).toHaveLength(80);
  });

  test("keeps only the error class and the time, and marks unknown feature ids", () => {
    const report = buildReport(
      input({ errors: [{ feature: "gone", time: 5, name: "Odd name!", action: "x" }] }),
    );
    expect(report.errors).toEqual([{ time: 5, feature: "other", error: "Error", message: "x" }]);
  });

  test("an empty error log gives an empty list", () => {
    expect(buildReport(input()).errors).toEqual([]);
  });

  test("the copied text parses and contains none of the fixture secrets", () => {
    const report = buildReport(
      input({
        origins: ["https://bank.example/*"],
        errors: [error(SECRETS[0] as string), error("fine")],
      }),
    );
    const text = reportText(report);
    expect(JSON.parse(text)).toEqual(report);
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    expect(text).not.toContain("bank.example");
  });
});

describe("readReport", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("reads the current state through the browser and core helpers", async () => {
    const fake = fakeBrowser();
    vi.stubGlobal("navigator", { userAgent: FIREFOX });
    const a = fakeFeature("a", { name: "Alpha", permissions: ["tabs"] });
    await setEnabled("a", true);
    await fake.browser.permissions.request({ permissions: ["tabs"], origins: ["<all_urls>"] });
    await fake.browser.storage.local.set({
      "core.errors": [
        { feature: "a", time: 9, name: "TypeError", action: "https://x.example/ failed" },
      ],
    });

    const report = await readReport([a]);
    expect(report.extension).toBe("2.0.0");
    expect(report.platform).toEqual({ os: "linux", arch: "x86-64" });
    expect(report.permissions).toEqual(["tabs"]);
    expect(report.hosts).toBe("all sites");
    expect(report.features).toEqual([{ id: "a", name: "Alpha", running: true }]);
    expect(report.errors).toEqual([]);
  });
});
