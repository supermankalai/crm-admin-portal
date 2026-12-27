import { gymBase } from "@/lib/gym-url";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { LinkTabs } from "@/components/link-tabs";
import { StatusDot } from "@/components/status-dot";
import { Badge } from "@/components/ui/badge";
import type { RowTone } from "@/domain/member-list";
import { LEAD_SOURCE_LABELS, LEAD_STAGE_LABELS, type LeadSource, type LeadStage } from "@/domain/marketing";
import { metaConnectionState } from "@/server/services/marketing/meta/connect";
import { whatsappConnectionState } from "@/server/services/whatsapp/connect";
import type { TenantContext } from "@/server/tenant/types";

/** Pieces shared by the marketing pages (server components; no client state). */

export function MarketingTabs({ slug, active, canManage }: { slug: string; active: "overview" | "leads" | "forms" | "meta" | "whatsapp"; canManage: boolean }) {
  const base = `${gymBase(slug)}/marketing`;
  return (
    <div className="mb-4">
      <LinkTabs
        label="Marketing"
        active={active}
        tabs={[
          { key: "overview", label: "Overview", href: base },
          { key: "leads", label: "Leads", href: `${base}/leads` },
          ...(canManage ? [{ key: "forms", label: "Lead forms", href: `${base}/forms` }] : []),
          { key: "meta", label: "Meta ads", href: `${base}/meta` },
          { key: "whatsapp", label: "WhatsApp", href: `${base}/whatsapp` },
        ]}
      />
    </div>
  );
}

const STAGE_VARIANT: Record<LeadStage, "secondary" | "info" | "warning" | "success" | "danger" | "outline"> = {
  NEW: "info",
  CONTACTED: "secondary",
  TRIAL_BOOKED: "warning",
  TRIAL_VISITED: "warning",
  JOINED: "success",
  LOST: "danger",
};

export function StageBadge({ stage }: { stage: LeadStage }) {
  return <Badge variant={STAGE_VARIANT[stage]}>{LEAD_STAGE_LABELS[stage]}</Badge>;
}

export function SourceChip({ source }: { source: LeadSource }) {
  return <Badge variant="outline" className="font-normal">{LEAD_SOURCE_LABELS[source]}</Badge>;
}

const STAGE_TONE: Record<LeadStage, RowTone> = {
  NEW: "info",
  CONTACTED: "neutral",
  TRIAL_BOOKED: "warn",
  TRIAL_VISITED: "warn",
  JOINED: "good",
  LOST: "bad",
};

/** A lead's stage in the new style: a dot and its word. */
export function StageDot({ stage }: { stage: LeadStage }) {
  return <StatusDot tone={STAGE_TONE[stage]}>{LEAD_STAGE_LABELS[stage]}</StatusDot>;
}

/** Where a lead came from, as quiet text (sources aren't colour-coded: colour would follow rank). */
export function SourceDot({ source }: { source: LeadSource }) {
  return <StatusDot tone="neutral">{LEAD_SOURCE_LABELS[source]}</StatusDot>;
}

/** Shown instead of a marketing page when the gym's plan doesn't include it. */
export function NotInPlan({ slug, canManageBilling }: { slug: string; canManageBilling: boolean }) {
  return (
    <div className="rounded-xl border bg-card p-8 text-center">
      <h1 className="type-title">Marketing &amp; leads isn&apos;t in your plan</h1>
      <p className="mt-2 text-sm text-muted-foreground">Track enquiries, free trials and who joined from which ad.</p>
      {canManageBilling && (
        <a href={`${gymBase(slug)}/billing`} className="mt-4 inline-block text-sm font-medium text-primary underline-offset-4 hover:underline">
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
    <div role="alert" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-500/50 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      <AlertTriangle className="size-4 shrink-0" aria-hidden />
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
    <div role="alert" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-500/50 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      <AlertTriangle className="size-4 shrink-0" aria-hidden />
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
