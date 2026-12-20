"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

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
  return (
    <nav aria-label="Platform admin" className="flex gap-1">
      {ITEMS.map((item) => {
        const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
              active ? "border-primary text-foreground" : "border-transparent"
            )}
          >
            {item.label}
            {item.href === "/admin/trial-requests" && pendingTrials > 0 && (
              <span className="ml-1.5 rounded-full bg-primary px-1.5 py-0.5 text-xs text-primary-foreground tabular-nums" aria-label={`${pendingTrials} waiting for review`}>
                {pendingTrials}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
