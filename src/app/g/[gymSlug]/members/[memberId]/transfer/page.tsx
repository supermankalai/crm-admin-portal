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
import { transferOptions } from "@/server/services/members/plan-change";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { TransferForm } from "./transfer-form";

export const metadata: Metadata = { title: "Transfer membership" };

export default async function TransferPage({ params, searchParams }: { params: Promise<{ gymSlug: string; memberId: string }>; searchParams: Promise<{ membership?: string }> }) {
  const { gymSlug, memberId } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "members.edit") || !hasPermission(ctx, "payments.record")) return <AccessDenied what="transferring memberships" />;
  if (!ctx.access.writable || ctx.supportSessionId) return <AccessDenied what="transferring memberships while the gym is read-only" />;
  const membershipId = (await searchParams).membership;
  if (!membershipId) notFound();
  const options = await transferOptions(ctx, membershipId).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  if (options.member.id !== memberId) notFound();
  const back = `${gymBase(gymSlug)}/members/${memberId}?tab=memberships`;

  return (
    <div>
      <PageHeader
        title={`Transfer ${options.member.firstName}'s membership`}
        description="The days left go to another person, ending on the same day. Payments and history stay with the member giving them."
        actions={
          <Button asChild variant="outline">
            <Link href={back}>Back to {options.member.firstName}</Link>
          </Button>
        }
      />
      {options.blocked || options.current.daysLeft === null ? (
        <Card>
          <EmptyState title="This membership can't be transferred right now" description={options.blocked ?? undefined} />
        </Card>
      ) : (
        <TransferForm
          gymSlug={gymSlug}
          giver={options.member}
          current={{ ...options.current, daysLeft: options.current.daysLeft }}
          rules={options.rules}
          today={options.today}
          currency={ctx.gym.currency}
          taxRateBps={ctx.gym.taxRateBps}
          canAddMembers={hasPermission(ctx, "members.create")}
        />
      )}
    </div>
  );
}
