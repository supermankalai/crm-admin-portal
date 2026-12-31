import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { Tags } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { StatusDot } from "@/components/status-dot";
import { formatMoneyFigure, minorToMajorInput } from "@/domain/money";
import { listMembershipPlans } from "@/server/services/membership-plans";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { onlinePayAvailable } from "@/server/services/online-pay/settings";
import { ArchivePlanButton } from "./archive-plan-button";
import { PlanDialog } from "./plan-dialog";

export const metadata: Metadata = { title: "Membership plans" };

const TYPE_LABELS: Record<string, string> = { MONTHLY: "Monthly", QUARTERLY: "Quarterly", YEARLY: "Yearly", CLASS_PACK: "Class pack" };

export default async function PlansPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "plans.view")) return <AccessDenied what="membership plans" />;
  const plans = await listMembershipPlans(ctx);
  const canManage = hasPermission(ctx, "plans.manage") && ctx.access.writable && !ctx.supportSessionId;
  const online = onlinePayAvailable(ctx);
  const studio = Boolean(ctx.plan?.features.studio);
  const figure = (v: number) => formatMoneyFigure(v, ctx.gym.currency);

  return (
    <>
      <PageHeader
        title="Membership plans"
        actions={canManage && <PlanDialog gymSlug={ctx.gym.slug} currency={ctx.gym.currency} online={online} />}
      />
      {plans.length === 0 ? (
        <div className="rounded-[22px] border bg-card shadow-card">
          <EmptyState
            icon={<Tags />}
            title="No membership plans yet"
            description="Create your first plan, for example a monthly membership."
            action={canManage && <PlanDialog gymSlug={ctx.gym.slug} currency={ctx.gym.currency} online={online} />}
          />
        </div>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {plans.map((p, i) => (
            <li
              key={p.id}
              className="animate-rise-in flex flex-col rounded-[22px] border bg-card shadow-card"
              style={{ "--i": Math.min(i, 8) } as CSSProperties}
            >
              <div className="flex-1 px-6 pt-6">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">{TYPE_LABELS[p.type] ?? p.type}</p>
                    <h2 className="type-section mt-1 break-words">{p.name}</h2>
                  </div>
                  <StatusDot tone={p.isActive ? "good" : "neutral"} className="mt-0.5">
                    {p.isActive ? "On sale" : "Not on sale"}
                  </StatusDot>
                </div>
                {p.description && <p className="mt-2 line-clamp-2 text-[13px] text-muted-foreground">{p.description}</p>}
                <p className="type-fig mt-5 text-[2.5rem]">{figure(p.priceMinor)}</p>
                <p className="mt-1.5 text-[13px] text-muted-foreground">
                  {p.classCredits ? `${p.classCredits} classes in ${p.durationDays} days` : `${p.durationDays} days`}
                </p>
                {((online && p.sellOnline) || (studio && p.includesStudio) || p.maxDiscountPct > 0) && (
                  <p className="mt-3 flex flex-wrap gap-1.5">
                    {p.maxDiscountPct > 0 && <span className="rounded-full bg-good/10 px-2.5 py-0.5 text-xs font-medium text-good-text">Up to {p.maxDiscountPct}% off</span>}
                    {online && p.sellOnline && <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">Sold in the app</span>}
                    {studio && p.includesStudio && <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">Includes Studio</span>}
                  </p>
                )}
              </div>
              <dl className="mx-6 mt-5 grid grid-cols-3 divide-x border-t py-4 text-[13px]">
                <div className="pr-3">
                  <dt className="text-xs text-muted-foreground">Members</dt>
                  <dd className="mt-1 font-semibold tabular-nums">{p.activeMemberships.toLocaleString("en-IN")}</dd>
                </div>
                <div className="px-3">
                  <dt className="text-xs text-muted-foreground">Freezing</dt>
                  <dd className="mt-1 font-medium">{p.allowFreeze ? `Up to ${p.maxFreezeDays} days` : "Not allowed"}</dd>
                </div>
                <div className="pl-3">
                  <dt className="text-xs text-muted-foreground">Cancelling</dt>
                  <dd className="mt-1 font-medium">
                    {p.cancellationNoticeDays ? `${p.cancellationNoticeDays} days' notice` : "Immediate"}
                    {p.cancellationFeeMinor > 0 && <span className="block text-xs font-normal text-muted-foreground">Fee {figure(p.cancellationFeeMinor)}</span>}
                  </dd>
                </div>
              </dl>
              {canManage && (
                <div className="flex justify-end gap-1 border-t px-4 py-2.5">
                  <PlanDialog
                    gymSlug={ctx.gym.slug}
                    currency={ctx.gym.currency}
                    online={online}
                    plan={{
                      planId: p.id,
                      name: p.name,
                      description: p.description ?? "",
                      type: p.type as Exclude<typeof p.type, "TRIAL">, // the free-trial plan is never listed here
                      price: minorToMajorInput(p.priceMinor),
                      durationDays: p.durationDays,
                      classCredits: p.classCredits ?? "",
                      allowFreeze: p.allowFreeze,
                      maxFreezeDays: p.maxFreezeDays,
                      cancellationNoticeDays: p.cancellationNoticeDays,
                      cancellationFee: minorToMajorInput(p.cancellationFeeMinor),
                      isActive: p.isActive,
                      sellOnline: p.sellOnline,
                      maxDiscountPct: p.maxDiscountPct,
                      allowUpgrade: p.allowUpgrade,
                      allowTransfer: p.allowTransfer,
                      transferFee: minorToMajorInput(p.transferFeeMinor),
                      transferMinDaysLeft: p.transferMinDaysLeft,
                      maxTransfers: p.maxTransfers,
                      upgradeCredits: p.upgradeCredits,
                      upgradeDefault: p.upgradeDefault,
                    }}
                  />
                  <ArchivePlanButton gymSlug={ctx.gym.slug} planId={p.id} name={p.name} activeMemberships={p.activeMemberships} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
