import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { gymBase } from "@/lib/gym-url";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { listFoods } from "@/server/services/diet/foods";
import { dietMemberName } from "@/server/services/diet/plans";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { builderFoods } from "../builder-data";
import { BLANK_DIET_PLAN, PlanBuilder } from "../plan-builder";

export const metadata: Metadata = { title: "New diet plan" };

/** A new template, or (with ?member=) a plan straight for one client. */
export default async function NewDietPlanPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<{ member?: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "workouts.manage") || !ctx.access.writable || ctx.supportSessionId) return <AccessDenied what="new diet plans" />;
  const memberId = (await searchParams).member?.slice(0, 64) || null;
  const memberName = memberId
    ? await dietMemberName(ctx, memberId).catch((error: unknown) => {
        if (error instanceof NotFoundError || error instanceof ForbiddenError) notFound();
        throw error;
      })
    : null;
  const { foods } = await listFoods(ctx);
  const back = memberId ? `${gymBase(ctx.gym.slug)}/members/${memberId}?tab=diet` : `${gymBase(ctx.gym.slug)}/diet`;
  return (
    <>
      <Link href={back} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> {memberName ?? "Diet plans"}
      </Link>
      <PageHeader
        title={memberName ? `Diet plan for ${memberName}` : "New diet plan"}
        description={memberName ? "Saving makes it their diet plan in the app, in place of the one they have now." : "Build it once as a template, then give a copy to any member."}
      />
      <PlanBuilder gymSlug={ctx.gym.slug} foods={builderFoods(ctx.gym.slug, foods)} initial={BLANK_DIET_PLAN} memberId={memberId} />
    </>
  );
}
