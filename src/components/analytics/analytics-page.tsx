import { Download } from "lucide-react";
import type { ReactNode } from "react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { UpgradeNotice } from "@/components/upgrade-notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { featureMessage } from "@/domain/plan-limits";
import { resolveRange, type DateRange } from "@/domain/reports";
import { gymBase } from "@/lib/gym-url";
import { hasFeature, planLimitsOf } from "@/server/plan/limits";
import { todayFor } from "@/server/services/members/shared";
import { describeRange, rangePresets } from "@/server/services/reports";
import { hasPermission, requireGymAccess, type TenantContext } from "@/server/tenant";

export type AnalyticsSearch = { range?: string; from?: string; to?: string };

/** An Export button: a report kind of the CSV route (/api/g/<slug>/reports/<kind>) or a full href. */
export type AnalyticsExport = { label: string; kind?: string; href?: string };

type Opened =
  | { ok: false; node: ReactNode }
  | {
      ok: true;
      ctx: TenantContext;
      range: DateRange;
      base: string;
      /** The page heading with the period picker (when `period`) and Export buttons. */
      header: (opts: { title: string; description?: string; period?: boolean; exports?: AnalyticsExport[] }) => ReactNode;
    };

/**
 * Every Analytics page starts here: owners and managers (reports.view) on plans with reports.
 * `path` is the page's path under the gym, e.g. "analytics/visits", for the period links.
 */
export async function openAnalytics(params: Promise<{ gymSlug: string }>, searchParams: Promise<AnalyticsSearch>, path: string, title: string): Promise<Opened> {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "reports.view")) return { ok: false, node: <AccessDenied what="analytics" /> };
  if (!hasFeature(ctx, "reports")) {
    return {
      ok: false,
      node: (
        <>
          <PageHeader title={title} />
          <UpgradeNotice message={featureMessage(planLimitsOf(ctx), "reports")} canManageBilling={hasPermission(ctx, "billing.manage")} />
        </>
      ),
    };
  }
  const sp = await searchParams;
  const today = todayFor(ctx);
  const range = resolveRange(sp.from, sp.to, today);
  const base = `${gymBase(ctx.gym.slug)}/${path}`;
  const presets = rangePresets(ctx);
  const activePreset = sp.range === "custom" ? "custom" : (presets.find((p) => p.from === range.from && p.to === range.to)?.label ?? "custom");
  const canExport = hasPermission(ctx, "reports.export");
  const exportAllowed = canExport && hasFeature(ctx, "csvExport");
  const query = `from=${range.from}&to=${range.to}`;

  const header = ({ title: heading, description, period = true, exports = [] }: { title: string; description?: string; period?: boolean; exports?: AnalyticsExport[] }) => (
    <>
      <PageHeader
        title={heading}
        description={description ?? (period ? `${describeRange(range)}, times in ${ctx.gym.timezone}` : undefined)}
        actions={
          canExport &&
          exports.map((e) => {
            const href = e.href ?? `/api/g/${ctx.gym.slug}/reports/${e.kind}?${query}`;
            return exportAllowed ? (
              <Button key={e.label} asChild variant="outline">
                <a href={href} download>
                  <Download aria-hidden /> {e.label}
                </a>
              </Button>
            ) : (
              <Button key={e.label} variant="outline" disabled title={featureMessage(planLimitsOf(ctx), "csvExport")}>
                <Download aria-hidden /> {e.label}
              </Button>
            );
          })
        }
      />
      {period && (
        <div className="mb-6 grid gap-3">
          <Segmented
            label="Period"
            className="min-w-0 shrink"
            items={[...presets.map((p) => ({ key: p.label, label: p.label, href: `${base}?from=${p.from}&to=${p.to}` })), { key: "custom", label: "Custom", href: `${base}?${query}&range=custom` }]}
            active={activePreset}
          />
          {activePreset === "custom" && (
            <form className="flex flex-wrap items-end gap-3" action={base}>
              <input type="hidden" name="range" value="custom" />
              <div className="grid gap-1.5">
                <Label htmlFor="analytics-from" className="text-xs">
                  From
                </Label>
                <Input id="analytics-from" name="from" type="date" defaultValue={range.from} max={range.to} className="w-40" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="analytics-to" className="text-xs">
                  To
                </Label>
                <Input id="analytics-to" name="to" type="date" defaultValue={range.to} max={today} className="w-40" />
              </div>
              <Button type="submit" variant="secondary">
                Show
              </Button>
            </form>
          )}
        </div>
      )}
    </>
  );

  return { ok: true, ctx, range, base, header };
}
