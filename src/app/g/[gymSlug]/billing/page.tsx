import type { Metadata } from "next";
import { Check, X } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { SubscriptionStatusDot } from "@/components/status-dots";
import { UpgradeNotice } from "@/components/upgrade-notice";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FEATURE_LABELS, LIMIT_LABELS, limitMessage, usageSummary, type FeatureKey, type LimitKind } from "@/domain/plan-limits";
import type { RowTone } from "@/domain/member-list";
import { humanizeEnum, periodText } from "@/domain/status-views";
import { cn } from "@/lib/utils";
import { planLimitsOf } from "@/server/plan/limits";
import { getBillingOverview } from "@/server/services/billing-overview";
import { hasPermission, requireGymAccess } from "@/server/tenant";

export const metadata: Metadata = { title: "Plan & billing" };

const ACTION_LABEL: Record<string, string> = {
  TRIAL_STARTED: "Trial started",
  ACTIVATED: "Activated",
  EXTENDED: "Extended",
  PLAN_CHANGED: "Plan changed",
  SUSPENDED: "Suspended",
  REACTIVATED: "Reactivated",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};

const METER = { ok: "bg-[var(--chart-1)]", near: "bg-warn", full: "bg-bad" } as const;
const METER_TEXT = { ok: "text-muted-foreground", near: "text-warn-text", full: "text-bad-text" } as const;

export default async function BillingPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "billing.manage")) return <AccessDenied what="billing" />;
  const { usage, history } = await getBillingOverview(ctx);
  const plan = planLimitsOf(ctx);
  const fmt = (d: Date) => new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: ctx.gym.timezone }).format(d);
  const full = (Object.keys(usage) as LimitKind[]).filter((k) => !usage[k].allowed || usage[k].remaining === 0);
  const state: { tone: RowTone; text: string } = !ctx.access.writable ? { tone: "warn", text: "Read-only" } : ctx.access.isTrial ? { tone: "info", text: "Free trial" } : { tone: "good", text: "Active" };

  return (
    <>
      <PageHeader title="Plan & billing" description="Your GymPilot subscription, what it includes, and how much of it you use." />

      {full.length > 0 && (
        <div className="mb-4 grid gap-2">
          {full.map((k) => (
            <UpgradeNotice key={k} message={limitMessage(plan, k)} canManageBilling />
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <Panel title="Your plan" action={<StatusDot tone={state.tone}>{state.text}</StatusDot>} className="animate-rise-in">
          <p className="type-fig text-[2.75rem]">{ctx.plan?.name ?? "No plan"}</p>
          <p className="mt-2 text-[13px] text-muted-foreground">{periodText(ctx.access, fmt)}</p>
          <ul className="mt-5 grid gap-2 text-sm" aria-label="What your plan includes">
            {(Object.keys(FEATURE_LABELS) as FeatureKey[]).map((f) => (
              <li key={f} className={cn("flex items-center gap-2.5", !plan.features[f] && "text-muted-foreground")}>
                {plan.features[f] ? <Check className="size-4 shrink-0 text-good-text" aria-hidden /> : <X className="size-4 shrink-0 opacity-60" aria-hidden />}
                {FEATURE_LABELS[f]}
                <span className="sr-only">{plan.features[f] ? "included" : "not included"}</span>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-xs text-muted-foreground">Billing is handled by the GymPilot team. Contact them to upgrade or renew.</p>
        </Panel>

        <div className="grid min-w-0 grid-cols-1 gap-4 lg:col-span-2">
        <Panel title="Usage" description="New members, staff or locations can't be added beyond your plan's limits." className="animate-rise-in">
          <div className="grid gap-6 pt-1">
            {(Object.keys(usage) as LimitKind[]).map((k, i) => {
              const u = usage[k];
              const m = usageSummary(u.used, u.limit);
              return (
                <div key={k} className="grid gap-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-sm">
                    <span className="font-medium first-letter:uppercase">{LIMIT_LABELS[k].plural}</span>
                    <span className={cn("tabular-nums", METER_TEXT[m.level])}>{m.text}</span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="meter" aria-label={`${LIMIT_LABELS[k].plural} used`} aria-valuemin={0} aria-valuemax={u.limit} aria-valuenow={u.used}>
                    <div className={cn("animate-bar-reveal h-full rounded-full", METER[m.level])} style={{ width: `${m.pct}%`, animationDelay: `${80 + i * 60}ms` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>

      <Panel title="Subscription history" body="flush">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Date</TableHead>
              <TableHead>Change</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Period end</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {history.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                  No changes yet.
                </TableCell>
              </TableRow>
            )}
            {history.map((h) => (
              <TableRow key={h.id}>
                <TableCell className="whitespace-nowrap">{fmt(h.createdAt)}</TableCell>
                <TableCell>{ACTION_LABEL[h.action] ?? humanizeEnum(h.action)}</TableCell>
                <TableCell className={cn(!h.toPlanName && "text-muted-foreground")}>{h.toPlanName ?? "No change"}</TableCell>
                <TableCell>
                  <SubscriptionStatusDot status={h.toStatus} />
                </TableCell>
                <TableCell className={cn("whitespace-nowrap", !h.newPeriodEnd && "text-muted-foreground")}>{h.newPeriodEnd ? fmt(h.newPeriodEnd) : "No end date"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
        </div>
      </div>
    </>
  );
}
