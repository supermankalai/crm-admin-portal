import { gymBase } from "@/lib/gym-url";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { StatusDot } from "@/components/status-dot";
import type { RowTone } from "@/domain/member-list";
import { LEAD_SOURCE_LABELS, LEAD_STAGE_LABELS, type LeadSource, type LeadStage } from "@/domain/marketing";
import { metaConnectionState } from "@/server/services/marketing/meta/connect";
import { whatsappConnectionState } from "@/server/services/whatsapp/connect";
import type { TenantContext } from "@/server/tenant/types";

/** Pieces shared by the marketing pages (server components; no client state). */

const STAGE_TONE: Record<LeadStage, RowTone> = {
  NEW: "info",
  CONTACTED: "neutral",
  TRIAL_BOOKED: "warn",
  TRIAL_VISITED: "warn",
  JOINED: "good",
  LOST: "bad",
};

/** A lead's stage in the new style: a dot and its word. */
export function StageDot({ stage, className }: { stage: LeadStage; className?: string }) {
  return (
    <StatusDot tone={STAGE_TONE[stage]} className={className}>
      {LEAD_STAGE_LABELS[stage]}
    </StatusDot>
  );
}

/** Where a lead came from, as quiet text (sources aren't colour-coded: colour would follow rank). */
export function SourceDot({ source }: { source: LeadSource }) {
  return <StatusDot tone="neutral">{LEAD_SOURCE_LABELS[source]}</StatusDot>;
}

/** Shown instead of a marketing page when the gym's plan doesn't include it. */
export function NotInPlan({ slug, canManageBilling }: { slug: string; canManageBilling: boolean }) {
  return (
    <div className="rounded-[22px] border bg-card p-8 text-center shadow-card">
      <h1 className="type-title">Marketing &amp; leads isn&apos;t in your plan</h1>
      <p className="mt-2 text-sm text-muted-foreground">Track enquiries, free trials and who joined from which ad.</p>
      {canManageBilling && (
        <a href={`${gymBase(slug)}/billing`} className="mt-4 inline-block text-sm font-medium underline underline-offset-4">
          See plans
        </a>
      )}
    </div>
  );
}

/** Meta stopped accepting the gym's connection: leads from lead ads are paused until someone reconnects. */
export function MetaBanner({ slug, status, reason, hideLink = false }: { slug: string; status: string | null; reason: string | null; hideLink?: boolean }) {
  if (status !== "NEEDS_RECONNECT") return null;
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[16px] border border-warn/50 bg-warn/10 px-4 py-3 text-sm">
      <AlertTriangle className="size-4 shrink-0 text-warn-text" aria-hidden />
      <span className="min-w-0 flex-1">
        <strong>Meta needs reconnecting.</strong> Leads from Facebook and Instagram are paused{reason ? ` (${reason})` : ""}. They&apos;ll come in once you reconnect.
      </span>
      {!hideLink && (
        <Link href={`${gymBase(slug)}/marketing/meta`} className="font-medium underline underline-offset-4">
          Reconnect
        </Link>
      )}
    </div>
  );
}

/** WhatsApp's automatic messages are paused: Meta needs a payment method, or the number needs reconnecting. */
export function WhatsAppBanner({ slug, status, hideLink = false }: { slug: string; status: string | null; hideLink?: boolean }) {
  if (status !== "PAYMENT_NEEDED" && status !== "NEEDS_RECONNECT") return null;
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[16px] border border-warn/50 bg-warn/10 px-4 py-3 text-sm">
      <AlertTriangle className="size-4 shrink-0 text-warn-text" aria-hidden />
      <span className="min-w-0 flex-1">
        {status === "PAYMENT_NEEDED" ? (
          <>
            <strong>WhatsApp messages are paused.</strong> Meta needs a payment method for your WhatsApp account. Messages wait and go out once it&apos;s added.
          </>
        ) : (
          <>
            <strong>WhatsApp needs reconnecting.</strong> Automatic messages are paused until you reconnect.
          </>
        )}
      </span>
      {!hideLink && (
        <Link href={`${gymBase(slug)}/marketing/whatsapp`} className="font-medium underline underline-offset-4">
          Open WhatsApp
        </Link>
      )}
    </div>
  );
}

/** The banners, looked up for this gym. */
export async function MetaBannerFor({ ctx }: { ctx: TenantContext }) {
  const [s, wa] = await Promise.all([metaConnectionState(ctx), whatsappConnectionState(ctx)]);
  return (
    <>
      <MetaBanner slug={ctx.gym.slug} status={s?.status ?? null} reason={s?.statusReason ?? null} />
      <WhatsAppBanner slug={ctx.gym.slug} status={wa?.status ?? null} />
    </>
  );
}
