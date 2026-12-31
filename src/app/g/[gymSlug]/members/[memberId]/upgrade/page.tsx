import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { canExceedDiscountLimit } from "@/domain/billing";
import { gymBase } from "@/lib/gym-url";
import { NotFoundError } from "@/server/errors";
import { upgradeOptions } from "@/server/services/members/plan-change";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { UpgradeForm } from "./upgrade-form";

export const metadata: Metadata = { title: "Upgrade plan" };

export default async function UpgradePage({ params, searchParams }: { params: Promise<{ gymSlug: string; memberId: string }>; searchParams: Promise<{ membership?: string }> }) {
  const { gymSlug, memberId } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "payments.record")) return <AccessDenied what="upgrading memberships" />;
  if (!ctx.access.writable || ctx.supportSessionId) return <AccessDenied what="upgrading memberships while the gym is read-only" />;
  const membershipId = (await searchParams).membership;
  if (!membershipId) notFound();
  const options = await upgradeOptions(ctx, membershipId).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  if (options.member.id !== memberId) notFound();
  const back = `${gymBase(gymSlug)}/members/${memberId}?tab=memberships`;

  return (
    <div>
      <PageHeader
        title={`Upgrade ${options.member.firstName}'s plan`}
        description="Pick the new plan, then how the money already paid for the current plan counts."
        actions={
          <Button asChild variant="outline">
            <Link href={back}>Back to {options.member.firstName}</Link>
          </Button>
        }
      />
      {options.blocked ? (
        <Card>
          <EmptyState title="This membership can't be upgraded right now" description={options.blocked} />
        </Card>
      ) : (
        <UpgradeForm
          gymSlug={gymSlug}
          memberId={memberId}
          memberName={options.member.name}
          current={options.current}
          plans={options.plans}
          ways={options.ways}
          defaultWay={options.defaultWay}
          today={options.today}
          currency={ctx.gym.currency}
          taxRateBps={ctx.gym.taxRateBps}
          canExceedDiscount={canExceedDiscountLimit(ctx.role)}
        />
      )}
    </div>
  );
}
