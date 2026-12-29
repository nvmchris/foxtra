// Shared text matcher: case and accent insensitive, every query word must match some field.
// A word is matched with typos only if no item contains it as typed.
const WORD_CHAR = /[\p{L}\p{N}]/u;
const SEPARATOR = /[^\p{L}\p{N}]+/u;

function fold(text: unknown): string {
  return typeof text === "string"
    ? text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    : "";
}

// Tier 0 when the word starts a word in the field, 1 when it is inside one, Infinity when absent.
function substringTier(field: string, word: string): number {
  let at = field.indexOf(word);
  if (at === -1) return Infinity;
  while (at !== -1) {
    if (at === 0 || !WORD_CHAR.test(field[at - 1])) return 0;
    at = field.indexOf(word, at + 1);
  }
  return 1;
}

// Optimal string alignment distance: insertions, deletions, substitutions and adjacent swaps.
function editDistance(a: string, b: string): number {
  const d: number[][] = [];
  for (let i = 0; i <= a.length; i++) d.push([i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

// Short words must match exactly, so typo tolerance does not flood results.
// shortcut: typo budget is a fixed length table, tune it if real queries misfire
function typoBudget(length: number): number {
  return length < 4 ? 0 : length < 8 ? 1 : 2;
}

// Lower is better: field order first, then word start, word middle, typo.
function wordCost(word: string, fields: string[], budget: number): number {
  let best = Infinity;
  fields.forEach((field, index) => {
    let tier = substringTier(field, word);
    if (tier === Infinity && budget > 0) {
      // The length check is what keeps a page's huge title from freezing the search.
      const near = (part: string) =>
        Math.abs(part.length - word.length) <= budget && editDistance(word, part) <= budget;
      if (field.split(SEPARATOR).some(near)) tier = 2;
    }
    best = Math.min(best, index * 3 + tier);
  });
  return best;
}

/** Returns the items that match every word of the query, best matches first, ties in input order. */
export function searchItems<T>(
  items: readonly T[],
  query: string,
  fieldsOf: (item: T) => readonly unknown[],
): T[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!query.trim()) return [...items];
  // A query that is only accents or marks folds to nothing: match nothing, not everything.
  if (words.length === 0) return [];
  const folded = items.map((item) => [item, fieldsOf(item).map(fold)] as const);
  const budgets = words.map((word) =>
    folded.some(([, fields]) => fields.some((field) => field.includes(word)))
      ? 0
      : typoBudget(word.length),
  );
  const ranked: [T, number][] = [];
  for (const [item, fields] of folded) {
    let total = 0;
    for (const [i, word] of words.entries()) {
      const cost = wordCost(word, fields, budgets[i]);
      if (cost === Infinity) {
        total = Infinity;
        break;
      }
      total += cost;
    }
    if (total !== Infinity) ranked.push([item, total]);
  }
  return ranked.sort((a, b) => a[1] - b[1]).map(([item]) => item);
}
