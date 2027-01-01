import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { formatDate, localDate } from "@/domain/dates";
import { DIET_GOAL_LABELS, PLAN_FOOD_TYPE_LABELS } from "@/domain/diet";
import { gymBase } from "@/lib/gym-url";
import { NotFoundError } from "@/server/errors";
import { listFoods } from "@/server/services/diet/foods";
import { getDietPlan } from "@/server/services/diet/plans";
import { trainerClients } from "@/server/services/fitness/trainer";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { builderPlan, foodsForPlan } from "../builder-data";
import { PLAN_STATUS } from "../diet-shared";
import { PlanBuilder } from "../plan-builder";
import { DietStatusButtons, GiveDietPlan } from "../plan-controls";

export const metadata: Metadata = { title: "Diet plan" };

/** One diet plan: edit it in place (author or manager), give it to a member, print it. */
export default async function DietPlanPage({ params }: { params: Promise<{ gymSlug: string; planId: string }> }) {
  const { gymSlug, planId } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "workouts.manage")) return <AccessDenied what="diet plans" />;
  const plan = await getDietPlan(ctx, planId).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const canWrite = ctx.access.writable && !ctx.supportSessionId;
  const [{ foods }, { clients }] = await Promise.all([listFoods(ctx), trainerClients(ctx)]);
  const base = `${gymBase(gymSlug)}/diet`;
  const today = localDate(new Date(), ctx.gym.timezone);

  return (
    <>
      <Link href={plan.member ? `${gymBase(gymSlug)}/members/${plan.member.id}?tab=diet` : base} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> {plan.member ? plan.member.name : "Diet plans"}
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-2">
          <h1 className="type-title">{plan.title}</h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <StatusDot tone={PLAN_STATUS[plan.status].tone}>{PLAN_STATUS[plan.status].label}</StatusDot>
            <span>
              {DIET_GOAL_LABELS[plan.goal]}, {PLAN_FOOD_TYPE_LABELS[plan.foodType].toLowerCase()}
            </span>
            <span>
              {plan.member ? (
                <>
                  For{" "}
                  <Link href={`${gymBase(gymSlug)}/members/${plan.member.id}?tab=diet`} className="font-medium text-foreground hover:underline">
                    {plan.member.name}
                  </Link>
                </>
              ) : (
                "Template"
              )}
            </span>
            <span>By {plan.trainer}</span>
            {plan.reviewOn && <span>Review on {formatDate(plan.reviewOn, ctx.gym.timezone)}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href={`${base}/${plan.id}/print`} target="_blank">
              <Printer aria-hidden /> Print or save PDF
            </Link>
          </Button>
          {canWrite && plan.canEdit && <DietStatusButtons gymSlug={gymSlug} planId={plan.id} status={plan.status} forMember={!!plan.member} />}
          {canWrite && !plan.member && plan.status !== "ARCHIVED" && (
            <GiveDietPlan gymSlug={gymSlug} planId={plan.id} today={today} clients={clients.map((c) => ({ memberId: c.memberId, name: c.name }))} anyMember={ctx.role === "OWNER" || ctx.role === "MANAGER"} />
          )}
        </div>
      </div>
      {!plan.canEdit && <p className="mb-4 rounded-[12px] bg-muted px-4 py-3 text-sm text-muted-foreground">Written by {plan.trainer}. Only they or a manager can change it.</p>}
      <PlanBuilder key={plan.updatedAt} gymSlug={gymSlug} foods={foodsForPlan(gymSlug, foods, plan)} initial={builderPlan(plan)} planId={plan.id} readOnly={!canWrite || !plan.canEdit} />
    </>
  );
}
