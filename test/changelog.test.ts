/// <reference types="vite/client" />
import { expect, test } from "vitest";
import { getSetting } from "../src/core/settings";
import {
  isUnread,
  lastSeen,
  markSeen,
  parseChangelog,
  unseenReleases,
} from "../src/options/changelog";
import { fakeBrowser } from "./fake-browser";

const sample = `# Changelog

## [Unreleased]

### Added

- New thing
- Another thing

### Fixed

- A bug

## [1.0.0] - 2026-01-01

### Added

- First release
`;

test("splits releases, groups and items and ignores other text", () => {
  expect(parseChangelog(sample)).toEqual([
    {
      title: "Unreleased",
      groups: [
        { heading: "Added", items: ["New thing", "Another thing"] },
        { heading: "Fixed", items: ["A bug"] },
      ],
    },
    { title: "1.0.0", groups: [{ heading: "Added", items: ["First release"] }] },
  ]);
});

test("the real changelog parses into releases with items", async () => {
  const text = (await import("../CHANGELOG.md?raw")).default;
  const releases = parseChangelog(text);
  expect(releases[0].title).toBe("Unreleased");
  expect(releases[0].groups.flatMap((g) => g.items).length).toBeGreaterThan(0);
});

test("shows the releases newer than the last seen one", () => {
  const releases = parseChangelog(sample);
  expect(unseenReleases(releases, "1.0.0").map((r) => r.title)).toEqual(["Unreleased"]);
  expect(unseenReleases(releases, "").map((r) => r.title)).toEqual(["Unreleased", "1.0.0"]);
  expect(unseenReleases(releases, "0.5.0").map((r) => r.title)).toEqual(["Unreleased", "1.0.0"]);
});

test("only an update is unread, and only until its version is seen", () => {
  const update = { kind: "update" as const, version: "2.0.0", previousVersion: "1.0.0" };
  expect(isUnread(undefined, "", "2.0.0")).toBe(false);
  expect(isUnread({ kind: "install", version: "2.0.0" }, "", "2.0.0")).toBe(false);
  expect(isUnread(update, "", "2.0.0")).toBe(true);
  expect(isUnread(update, "1.0.0", "2.0.0")).toBe(true);
  expect(isUnread(update, "2.0.0", "2.0.0")).toBe(false);
});

test("opening the changelog remembers the version", async () => {
  fakeBrowser();
  expect(await getSetting(lastSeen)).toBe("");
  await markSeen("2.0.0");
  expect(await getSetting(lastSeen)).toBe("2.0.0");
});
