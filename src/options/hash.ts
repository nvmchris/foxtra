/** The feature id in a `#id` address, decoded once; null when empty or malformed. */
export function parseHash(hash: string): string | null {
  const raw = hash.replace(/^#/, "");
  if (raw === "") return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}
