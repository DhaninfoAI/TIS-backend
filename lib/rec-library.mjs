// Recommendation library: the fixed list of standard recommendations (rules/recommendations.json) offered in the
// viewer's "Add a recommendation" box, for search-as-you-type and "Suggested for this photo". The same list for every
// organisation. Nothing is learned from orders or from what reviewers type; to change it, edit the file and restart.
import { readFileSync } from 'node:fs';

const FILE = new URL('../rules/recommendations.json', import.meta.url);

/** [{ id, category, text, keywords, only? }] in file order. keywords: other words people search with ("bbq", "GFI"),
 *  never shown. only: suggested for a photo only when it mentions one of these (a breaker brand, a laundry room). */
export function loadLibrary(file = FILE) {
  const { categories } = JSON.parse(readFileSync(file, 'utf8'));
  return categories.flatMap(c => c.items.map(i => ({ category: c.name, text: i.text, keywords: i.keywords || '', ...(i.only && { only: i.only }) })))
    .map((e, n) => ({ id: `r${n + 1}`, ...e }));
}
