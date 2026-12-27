"use client";

import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/data-table/data-table";
import { StatusDot } from "@/components/status-dot";
import { GymStatusDot, SubscriptionStatusDot } from "@/components/status-dots";

export type GymRow = {
  id: string;
  slug: string;
  name: string;
  status: string;
  createdAt: Date;
  members: number;
  staff: number;
  checkIns30d: number;
  /** Meta lead ads connection status, or null when never connected. */
  meta: string | null;
  subscription: { status: string; currentPeriodEnd: Date; trialEndsAt: Date | null; plan: { code: string; name: string; maxMembers: number } } | null;
};

const date = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" });

const columns: ColumnDef<GymRow, unknown>[] = [
  {
    header: "Gym",
    cell: ({ row }) => (
      <Link href={`/admin/gyms/${row.original.id}`} className="group block">
        <span className="font-medium group-hover:underline">{row.original.name}</span>
        <span className="block text-xs text-muted-foreground">/g/{row.original.slug}</span>
      </Link>
    ),
  },
  { header: "Status", cell: ({ row }) => <GymStatusDot status={row.original.status} /> },
  {
    header: "Plan",
    cell: ({ row }) =>
      row.original.subscription ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-medium">{row.original.subscription.plan.name}</span>
          <SubscriptionStatusDot status={row.original.subscription.status} />
        </div>
      ) : (
        <span className="text-muted-foreground">No subscription</span>
      ),
  },
  {
    header: "Period ends",
    cell: ({ row }) => (row.original.subscription ? date.format(row.original.subscription.currentPeriodEnd) : <span className="text-muted-foreground">None</span>),
  },
  {
    header: "Members",
    cell: ({ row }) => (
      <span className="tabular-nums">
        {row.original.members.toLocaleString("en-IN")}
        {row.original.subscription && <span className="text-muted-foreground"> / {row.original.subscription.plan.maxMembers.toLocaleString("en-IN")}</span>}
      </span>
    ),
  },
  { header: "Staff", cell: ({ row }) => <span className="tabular-nums">{row.original.staff}</span> },
  { header: "Check-ins (30d)", cell: ({ row }) => <span className="tabular-nums">{row.original.checkIns30d.toLocaleString("en-IN")}</span> },
  {
    header: "Meta",
    cell: ({ row }) =>
      row.original.meta === "CONNECTED" ? (
        <StatusDot tone="good">Connected</StatusDot>
      ) : row.original.meta === "NEEDS_RECONNECT" ? (
        <StatusDot tone="warn">Needs reconnecting</StatusDot>
      ) : (
        <span className="text-muted-foreground">Not connected</span>
      ),
  },
  { header: "Created", cell: ({ row }) => date.format(row.original.createdAt) },
];

export function GymsTable({ rows }: { rows: GymRow[] }) {
  return <DataTable columns={columns} data={rows} empty="No gyms match these filters." caption="Gyms" />;
}
