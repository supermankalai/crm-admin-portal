"use client";

import { usePathname } from "next/navigation";
import { Segmented } from "@/components/ui/segmented";

const ITEMS = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/gyms", label: "Gyms" },
  { href: "/admin/trial-requests", label: "Trial requests" },
  { href: "/admin/plans", label: "Plans" },
  { href: "/admin/support", label: "Support access" },
  { href: "/admin/audit", label: "Audit log" },
];

/** pendingTrials: requests waiting for review, shown as a count on their tab. */
export function AdminNav({ pendingTrials = 0 }: { pendingTrials?: number }) {
  const pathname = usePathname();
  const active = ITEMS.find((item) => (item.exact ? pathname === item.href : pathname.startsWith(item.href)))?.href ?? null;
  return (
    <Segmented
      label="Platform admin"
      active={active}
      className="py-2"
      items={ITEMS.map((item) => ({
        key: item.href,
        href: item.href,
        label: item.label,
        count: item.href === "/admin/trial-requests" && pendingTrials > 0 ? pendingTrials : undefined,
      }))}
    />
  );
}
