import { expect, test } from "vitest";
import { categories, type Feature } from "../src/core/feature";
import { features } from "../src/core/features";
import manifest from "../static/manifest.json";
import { fakeFeature } from "./fake-browser";

function problems(list: Feature[], declared: Record<string, unknown> = manifest) {
  const optional = (declared.optional_permissions ?? []) as string[];
  const hosts = (declared.optional_host_permissions ?? []) as string[];
  const found: string[] = [];
  const ids = new Set<string>();
  const messages = new Set<string>();
  for (const feature of list) {
    const { id, name, description, category, permissions = [], origins = [] } = feature;
    if (ids.has(id)) found.push(`${id}: duplicate id`);
    ids.add(id);
    if (!/^[a-z0-9-]+$/.test(id)) found.push(`${id}: invalid id`);
    if (!name || !description) found.push(`${id}: missing name or description`);
    if (!(category in categories)) found.push(`${id}: unknown category`);
    for (const type of Object.keys(feature.messages ?? {})) {
      if (messages.has(type)) found.push(`${id}: duplicate message ${type}`);
      messages.add(type);
    }
    for (const other of feature.conflicts ?? []) {
      if (other === id || !list.some((f) => f.id === other)) {
        found.push(`${id}: bad conflict ${other}`);
      }
    }
    for (const permission of permissions) {
      if (!optional.includes(permission)) found.push(`${id}: ${permission} not in manifest`);
    }
    for (const origin of origins) {
      if (!hosts.includes("<all_urls>") && !hosts.includes(origin)) {
        found.push(`${id}: ${origin} not in manifest`);
      }
    }
  }
  return found;
}

test("every registered feature is valid", () => {
  expect(problems(features)).toEqual([]);
});

test("the check catches duplicate ids and undeclared permissions", () => {
  const bad = fakeFeature("a", { permissions: ["tabs"], origins: ["https://example.com/*"] });
  expect(problems([fakeFeature("a"), bad], {})).toEqual([
    "a: duplicate id",
    "a: tabs not in manifest",
    "a: https://example.com/* not in manifest",
  ]);
});
