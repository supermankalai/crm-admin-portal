/**
 * Filtering for the web app's command search (Ctrl/⌘+K): every word typed must start a word of
 * the item's label or keywords, so "rec pay" finds "Record a payment" but "ments" finds nothing.
 */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export function matchCommands<T extends { label: string; keywords?: string[] }>(items: T[], query: string): T[] {
  const wanted = words(query);
  if (wanted.length === 0) return items;
  return items.filter((item) => {
    const have = words([item.label, ...(item.keywords ?? [])].join(" "));
    return wanted.every((w) => have.some((h) => h.startsWith(w)));
  });
}

/** Member results belong to the query they were fetched for. While a newer query is still on its
 *  way, show none: pressing Enter must never open a member found for an older, shorter query. */
export function memberHitsFor<T>(found: { q: string; rows: T[] } | null, query: string): T[] {
  const q = query.trim();
  return found && q.length >= 2 && found.q === q ? found.rows : [];
}
