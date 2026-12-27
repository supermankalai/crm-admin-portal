import type { Metadata } from "next";
import { AccessDenied } from "@/components/access-denied";
import { MemberForm } from "@/components/members/member-form";
import { UpgradeNotice } from "@/components/upgrade-notice";
import { limitMessage } from "@/domain/plan-limits";
import { getUsage, planLimitsOf } from "@/server/plan/limits";
import { hasPermission, requireGymAccess } from "@/server/tenant";

export const metadata: Metadata = { title: "Add member" };

export default async function NewMemberPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "members.create")) return <AccessDenied what="adding members" />;
  if (!ctx.access.writable || ctx.supportSessionId) return <AccessDenied what="adding members while the gym is read-only" />;
  const usage = await getUsage(ctx);
  const canManageBilling = hasPermission(ctx, "billing.manage");

  const heading = {
    title: "Add member",
    description: `${usage.members.used.toLocaleString("en-IN")} of ${usage.members.limit.toLocaleString("en-IN")} members on your ${ctx.plan?.name ?? ""} plan.`,
  };

  return usage.members.remaining === 0 ? (
    <section className="rounded-[22px] border bg-card p-5 shadow-card sm:p-7">
      <h1 className="type-title">{heading.title}</h1>
      <p className="mt-1.5 mb-5 text-sm text-muted-foreground">{heading.description}</p>
      <UpgradeNotice message={limitMessage(planLimitsOf(ctx), "members")} canManageBilling={canManageBilling} />
    </section>
  ) : (
    <MemberForm gymSlug={ctx.gym.slug} mode={{ kind: "create" }} canManageBilling={canManageBilling} heading={heading} />
  );
}
