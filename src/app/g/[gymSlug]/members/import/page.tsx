import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { UpgradeNotice } from "@/components/upgrade-notice";
import { limitMessage } from "@/domain/plan-limits";
import { gymBase } from "@/lib/gym-url";
import { getUsage, planLimitsOf } from "@/server/plan/limits";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { MemberImport } from "./member-import";

export const metadata: Metadata = { title: "Import members" };

export default async function ImportMembersPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "members.import")) return <AccessDenied what="importing members" />;
  if (!ctx.access.writable || ctx.supportSessionId) return <AccessDenied what="importing members while the gym is read-only" />;
  const usage = await getUsage(ctx);

  return (
    <div>
      <PageHeader
        title="Import members"
        description={`Upload your existing member list from a CSV or Excel file. ${usage.members.used.toLocaleString("en-IN")} of ${usage.members.limit.toLocaleString("en-IN")} members used on your ${ctx.plan?.name ?? ""} plan.`}
        actions={
          <Button asChild variant="outline">
            <Link href={`${gymBase(ctx.gym.slug)}/members`}>
              <ArrowLeft aria-hidden /> Members
            </Link>
          </Button>
        }
      />
      {usage.members.remaining === 0 ? (
        <UpgradeNotice message={limitMessage(planLimitsOf(ctx), "members")} canManageBilling={hasPermission(ctx, "billing.manage")} />
      ) : (
        <MemberImport gymSlug={ctx.gym.slug} remaining={usage.members.remaining} />
      )}
    </div>
  );
}
