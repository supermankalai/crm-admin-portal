import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { pendingChoices } from "@/server/services/marketing/meta/connect";
import { marketingAvailable } from "@/server/services/marketing/shared";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { MarketingTabs, NotInPlan } from "../../marketing-shared";
import { ConfirmConnectionForm } from "../meta-actions";

export const metadata: Metadata = { title: "Confirm Meta connection" };

/** After Meta's window: the owner picks the Page, ad account and dataset (docs/MARKETING_META.md D2). */
export default async function ConfirmMetaPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "marketing.manage")) return <AccessDenied what="Meta connect" />;
  const slug = ctx.gym.slug;
  if (!marketingAvailable(ctx)) return <NotInPlan slug={slug} canManageBilling={hasPermission(ctx, "billing.manage")} />;
  const choices = await pendingChoices(ctx);
  // The choice is kept 30 minutes; after that, start again.
  if (!choices) redirect(`${gymBase(slug)}/marketing/meta?error=expired`);

  return (
    <>
      <PageHeader title="Confirm connection" description="Choose what this gym uses. You can change it later by reconnecting." />
      <MarketingTabs slug={slug} active="meta" canManage />
      <Card>
        <CardHeader>
          <CardTitle>Your Page and ad account</CardTitle>
          <CardDescription>
            {choices.pages.length === 0 ? "Meta didn't share any Pages. Reconnect and tick your gym's Page in the Meta window." : "Leads from this Page's lead ads will arrive on your lead board."}
          </CardDescription>
        </CardHeader>
        <CardContent>{choices.pages.length > 0 && <ConfirmConnectionForm gymSlug={slug} choices={choices} gymCurrency={ctx.gym.currency} />}</CardContent>
      </Card>
    </>
  );
}
