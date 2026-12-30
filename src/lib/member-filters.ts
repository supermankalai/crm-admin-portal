import type { FilterCounts } from "@/server/services/members/overview";

export type MemberFilterItem = { key: string; label: string; count: number };

const FILTERS: { key: Exclude<keyof FilterCounts, "nofinger" | "dues">; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "ending", label: "Ending" },
  { key: "expired", label: "Expired" },
  { key: "frozen", label: "Frozen" },
  { key: "none", label: "No membership" },
  { key: "trial", label: "Trial visitors" },
];

/**
 * The members list's filters with their counts: chips on smaller screens, the left menu on wide ones.
 * Inactive shows only while a link has it open; No fingerprint only for gyms with a biometric device;
 * Has dues (after Expired) only for staff who can see payments.
 */
export function memberFilterItems(counts: FilterCounts, status: string): MemberFilterItem[] {
  const items: MemberFilterItem[] = FILTERS.map((f) => ({ key: f.key, label: f.label, count: counts[f.key] }));
  if (counts.dues !== null) items.splice(items.findIndex((i) => i.key === "expired") + 1, 0, { key: "dues", label: "Has dues", count: counts.dues });
  if (status === "inactive") items.push({ key: "inactive", label: "Inactive", count: counts.expired + counts.frozen + counts.none });
  if (counts.nofinger !== null) items.push({ key: "nofinger", label: "No fingerprint", count: counts.nofinger });
  return items;
}
