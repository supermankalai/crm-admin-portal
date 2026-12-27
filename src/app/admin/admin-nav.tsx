"use client";

import { usePathname } from "next/navigation";
import { Segmented } from "@/components/ui/segmented";

const ITEMS = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/gyms", label: "Gyms" },
  { href: "/admin/trial-requests", label: "Trial requests" },
  { href: "/admin/demo-requests", label: "Demo requests" },
  { href: "/admin/plans", label: "Plans" },
  { href: "/admin/support", label: "Support access" },
  { href: "/admin/audit", label: "Audit log" },
];

/** Counts on their tabs: trial requests waiting for review, demo requests nobody has called yet. */
export function AdminNav({ pendingTrials = 0, newDemos = 0 }: { pendingTrials?: number; newDemos?: number }) {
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
        count: item.href === "/admin/trial-requests" && pendingTrials > 0 ? pendingTrials : item.href === "/admin/demo-requests" && newDemos > 0 ? newDemos : undefined,
      }))}
    />
  );
}
