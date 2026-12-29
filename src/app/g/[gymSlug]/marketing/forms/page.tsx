import { gymBase, gymJoinUrl } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import QRCode from "qrcode";
import { Printer } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { getEnv } from "@/server/env";
import { marketingAvailable } from "@/server/services/marketing/shared";
import { getMarketingSettings } from "@/server/services/marketing/trial";
import { guestPassSettings } from "@/server/services/marketing/guest-pass";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { MarketingSettingsForm } from "../lead-forms";
import { MetaBannerFor, NotInPlan } from "../marketing-shared";
import { CopyLink } from "./copy-link";
import { GuestPassForm } from "./guest-pass-form";

export const metadata: Metadata = { title: "Lead forms" };

/** Links to share, one per place, so each lead arrives tagged with where it came from. */
const LINKS = [
  { label: "Instagram bio and ads", src: "ig" },
  { label: "Facebook page and ads", src: "fb" },
  { label: "Google Business profile", src: "google" },
  { label: "Your website", src: "website" },
] as const;

export default async function LeadFormsPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "marketing.manage")) return <AccessDenied what="lead forms" />;
  const slug = ctx.gym.slug;
  if (!marketingAvailable(ctx)) return <NotInPlan slug={slug} canManageBilling={hasPermission(ctx, "billing.manage")} />;
  const [settings, guest] = await Promise.all([getMarketingSettings(ctx), guestPassSettings(ctx)]);
  const canWrite = ctx.access.writable && !ctx.supportSessionId;
  const base = gymJoinUrl(slug, getEnv().APP_URL.replace(/\/$/, ""));
  const qr = await QRCode.toDataURL(`${base}?c=poster`, { margin: 1, width: 220 });

  return (
    <>
      <PageHeader title="Lead forms" description="Your public join page: people book a free trial and arrive here as leads." />
      <MetaBannerFor ctx={ctx} />

      <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Panel
          title="Join page"
          description={
            settings.joinFormEnabled ? (
              <a href={base} target="_blank" rel="noreferrer" className="font-medium break-all text-foreground underline-offset-4 hover:underline">
                {base}
              </a>
            ) : (
              "Visitors see a message asking them to call or visit."
            )
          }
          action={settings.joinFormEnabled ? <StatusDot tone="good">Open</StatusDot> : <StatusDot tone="warn">Closed</StatusDot>}
        >
          <MarketingSettingsForm gymSlug={slug} initial={{ joinFormEnabled: settings.joinFormEnabled, trialDays: settings.trialDays }} canWrite={canWrite} />
        </Panel>

        <Panel title="QR poster" description="Put it at the front desk or in the window. Scans arrive as Website join form, poster.">
          <div className="flex flex-wrap items-center gap-5">
            {/* eslint-disable-next-line @next/next/no-img-element -- a generated data URL */}
            <img src={qr} alt={`QR code for ${base}`} width={148} height={148} className="rounded-[14px] border bg-white p-1.5" />
            <Button asChild variant="outline">
              <Link href={`${gymBase(slug)}/marketing/poster`} target="_blank">
                <Printer aria-hidden /> Print poster
              </Link>
            </Button>
          </div>
        </Panel>
      </div>

      <Panel
        className="mt-4"
        title="Guest passes and referrals"
        description="Members bring friends from the app. Each friend becomes a Referral lead in Follow-ups, marked with whose guest they are."
        action={guest.guestPassEnabled ? <StatusDot tone="good">On</StatusDot> : <StatusDot tone="neutral">Off</StatusDot>}
      >
        <GuestPassForm gymSlug={slug} initial={guest} canWrite={canWrite} />
      </Panel>

      <Panel className="mt-4" title="Links for each place" description="Use a different link in each place so the Leads page shows which one brings members. Add &c=offer-name for a campaign.">
        <ul className="-my-3 divide-y text-sm">
          {LINKS.map((l) => (
            <li key={l.src} className="grid gap-1.5 py-3 sm:grid-cols-[14rem_1fr] sm:items-center">
              <span className="text-muted-foreground">{l.label}</span>
              <CopyLink url={`${base}?src=${l.src}`} />
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
