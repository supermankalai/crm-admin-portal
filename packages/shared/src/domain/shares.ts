/** Parts of a whole (lead sources, payment methods) for a share bar. */
export type Share = { key: string; label: string; value: number };

/**
 * Biggest first, empty parts dropped. More than `max` parts: the biggest `max - 1` stay and the rest
 * (with any existing "other" part) fold into one "Other", last, so the bar never needs a sixth colour.
 */
export function foldShares<T extends Share>(items: T[], max = 5): Share[] {
  const other = items.filter((i) => i.key === "other").reduce((sum, i) => sum + i.value, 0);
  const rest = items.filter((i) => i.key !== "other" && i.value > 0).sort((a, b) => b.value - a.value);
  if (rest.length + (other > 0 ? 1 : 0) <= max) return other > 0 ? [...rest, { key: "other", label: "Other", value: other }] : rest;
  const kept = rest.slice(0, max - 1);
  const folded = rest.slice(max - 1).reduce((sum, i) => sum + i.value, other);
  return [...kept, { key: "other", label: "Other", value: folded }];
}
