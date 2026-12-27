import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { pendingChoices } from "@/server/services/marketing/meta/connect";
import { marketingAvailable } from "@/server/services/marketing/shared";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { NotInPlan } from "../../marketing-shared";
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
  const canWrite = ctx.access.writable && !ctx.supportSessionId;

  return (
    <>
      <Link href={`${gymBase(slug)}/marketing/meta`} className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Meta ads
      </Link>
      <PageHeader title="Confirm connection" description="Choose what this gym uses. You can change it later by reconnecting." />
      <Panel
        title="Your Page and ad account"
        description={choices.pages.length === 0 ? "Meta didn't share any Pages. Reconnect and tick your gym's Page in the Meta window." : "Leads from this Page's lead ads will arrive on your lead board."}
      >
        {choices.pages.length === 0 ? null : canWrite ? (
          <ConfirmConnectionForm gymSlug={slug} choices={choices} gymCurrency={ctx.gym.currency} />
        ) : (
          <p className="text-sm text-muted-foreground">This gym is read-only right now, so the connection can&apos;t be saved.</p>
        )}
      </Panel>
    </>
  );
}
