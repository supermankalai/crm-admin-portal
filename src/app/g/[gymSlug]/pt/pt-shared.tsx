import { gymBase } from "@/lib/gym-url";
import Link from "next/link";
import { LinkTabs } from "@/components/link-tabs";
import { StatusDot } from "@/components/status-dot";
import { formatInvoiceNumber } from "@/domain/billing";
import { formatDate } from "@/domain/dates";
import type { RowTone } from "@/domain/member-list";
import { PACKAGE_STATE_LABELS, PT_GOAL_LABELS, type PackageState, type PtGoal } from "@/domain/pt";

/** Pieces shared by the PT module's pages (server components; no client state). */

export function PtTabs({ slug, active }: { slug: string; active: "overview" | "clients" | "sessions" | "packages" }) {
  const base = `${gymBase(slug)}/pt`;
  return (
    <div className="mb-4">
      <LinkTabs
        label="Personal training"
        active={active}
        tabs={[
          { key: "overview", label: "Overview", href: base },
          { key: "clients", label: "Clients", href: `${base}/clients` },
          { key: "sessions", label: "Sessions", href: `${base}/sessions` },
          { key: "packages", label: "Packages", href: `${base}/packages` },
        ]}
      />
    </div>
  );
}

/** A client's goal as a quiet tag (a category, not a status). */
export function GoalBadge({ goal }: { goal: PtGoal | null }) {
  if (!goal) return <span className="text-xs text-muted-foreground">No goal set</span>;
  return <span className="inline-flex rounded-full bg-muted px-2 py-0.5 text-xs font-medium whitespace-nowrap">{PT_GOAL_LABELS[goal]}</span>;
}

export const SESSION_STATUS: Record<"SCHEDULED" | "COMPLETED" | "CANCELLED" | "NO_SHOW", { label: string; tone: RowTone }> = {
  SCHEDULED: { label: "Booked", tone: "info" },
  COMPLETED: { label: "Done", tone: "good" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
  NO_SHOW: { label: "No-show", tone: "warn" },
};

export function SessionStatusDot({ status }: { status: keyof typeof SESSION_STATUS }) {
  const s = SESSION_STATUS[status];
  return <StatusDot tone={s.tone}>{s.label}</StatusDot>;
}

/** "Online" beside a session that happens on a call (nothing for in-person ones). */
export function OnlineDot({ mode }: { mode: "IN_PERSON" | "ONLINE" | "HYBRID" }) {
  if (mode === "IN_PERSON") return null;
  return <StatusDot tone="info">{mode === "ONLINE" ? "Online" : "Hybrid"}</StatusDot>;
}

const PACKAGE_STATE_TONE: Record<PackageState, RowTone> = {
  active: "good",
  upcoming: "info",
  used_up: "neutral",
  expired: "warn",
  cancelled: "bad",
};

export type MemberPackage = {
  id: string;
  name: string;
  sessionsTotal: number;
  used: number;
  remaining: number;
  state: PackageState;
  startsOn: string;
  expiresOn: string;
  trainer: { id: string; name: string } | null;
  invoice: { id: string; number: number; status: string };
};

/** A member's PT packages: credits left, dates, and the invoice (linked for those who see payments). */
export function MemberPackagesList({ packages, slug, showInvoices }: { packages: MemberPackage[]; slug: string; showInvoices: boolean }) {
  if (packages.length === 0) return <p className="text-sm text-muted-foreground">No PT packages yet.</p>;
  return (
    <ul className="divide-y text-sm">
      {packages.map((p) => (
        <li key={p.id} className="grid gap-1.5 py-3 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{p.name}</span>
            <StatusDot tone={PACKAGE_STATE_TONE[p.state]}>{PACKAGE_STATE_LABELS[p.state]}</StatusDot>
          </div>
          {(p.state === "active" || p.state === "upcoming" || p.state === "used_up") && (
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={p.used} aria-valuemin={0} aria-valuemax={p.sessionsTotal} aria-label={`${p.name}: ${p.used} of ${p.sessionsTotal} sessions used or booked`}>
              <div className="h-full rounded-full bg-foreground/55" style={{ width: `${Math.min(100, (p.used / p.sessionsTotal) * 100)}%` }} />
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            <span className="font-medium text-foreground tabular-nums">
              {p.remaining} of {p.sessionsTotal}
            </span>{" "}
            left, {formatDate(p.startsOn)} – {formatDate(p.expiresOn)}
            {p.trainer ? `, with ${p.trainer.name}` : ", any trainer"}
            {", "}
            {showInvoices ? (
              <Link href={`${gymBase(slug)}/invoices/${p.invoice.id}`} className="font-medium text-foreground underline-offset-4 hover:underline">
                {formatInvoiceNumber(p.invoice.number)}
              </Link>
            ) : (
              formatInvoiceNumber(p.invoice.number)
            )}
            {p.invoice.status === "OPEN" && " (unpaid)"}
          </p>
        </li>
      ))}
    </ul>
  );
}
