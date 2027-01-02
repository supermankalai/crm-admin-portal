import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { gymBase } from "@/lib/gym-url";
import { NotFoundError } from "@/server/errors";
import { extendOptions } from "@/server/services/members/extend";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { ExtendForm } from "./extend-form";

export const metadata: Metadata = { title: "Extend membership" };

export default async function ExtendPage({ params, searchParams }: { params: Promise<{ gymSlug: string; memberId: string }>; searchParams: Promise<{ membership?: string }> }) {
  const { gymSlug, memberId } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "payments.record")) return <AccessDenied what="extending memberships" />;
  if (!ctx.access.writable || ctx.supportSessionId) return <AccessDenied what="extending memberships while the gym is read-only" />;
  const membershipId = (await searchParams).membership;
  if (!membershipId) notFound();
  const options = await extendOptions(ctx, membershipId).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  if (options.member.id !== memberId) notFound();
  const back = `${gymBase(gymSlug)}/members/${memberId}?tab=memberships`;

  return (
    <div>
      <PageHeader
        title={`Extend ${options.member.firstName}'s membership`}
        description="Add extra time to the membership they have: one of the plan's offers, or custom. Free or paid."
        actions={
          <Button asChild variant="outline">
            <Link href={back}>Back to {options.member.firstName}</Link>
          </Button>
        }
      />
      {options.blocked ? (
        <Card>
          <EmptyState title="This membership can't be extended right now" description={options.blocked} />
        </Card>
      ) : (
        <ExtendForm gymSlug={gymSlug} options={options} currency={ctx.gym.currency} back={back} />
      )}
    </div>
  );
}
