import { expect, test } from "vitest";
import manifest from "../static/manifest.json";
import approved from "./approved-permissions.json";

/** Everything Firefox grants at install, without asking when a feature is switched on. */
function required(declared: Record<string, unknown>) {
  const list = (key: string) => [...((declared[key] ?? []) as string[])].sort();
  const scripts = (declared.content_scripts ?? []) as { matches?: string[] }[];
  return {
    permissions: list("permissions"),
    host_permissions: list("host_permissions"),
    content_scripts: scripts.flatMap(({ matches = [] }) => matches).sort(),
  };
}

test("required permissions are the approved ones", () => {
  expect(
    required(manifest),
    "Required permissions changed. If that is intended, update test/approved-permissions.json in the same PR and explain why.",
  ).toEqual(approved);
});

test("a new permission, host or content script is noticed", () => {
  const changed = [
    { permissions: [...manifest.permissions, "history"] },
    { host_permissions: ["<all_urls>"] },
    { content_scripts: [{ matches: ["https://example.com/*"] }] },
  ];
  for (const change of changed) {
    expect(required({ ...manifest, ...change })).not.toEqual(approved);
  }
});
