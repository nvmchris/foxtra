/**
 * Values set by an organization with a managed storage manifest, by the same keys as in
 * storage.local. They override the user's values, which are left as they are.
 */
export async function readManaged(keys: string[]): Promise<Record<string, unknown>> {
  try {
    return await browser.storage.managed.get(keys);
  } catch {
    return {}; // Firefox rejects when there is no managed storage manifest.
  }
}
