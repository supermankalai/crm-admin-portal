import { gymBase, gymJoinUrl } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import QRCode from "qrcode";
import { Printer } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getEnv } from "@/server/env";
import { marketingAvailable } from "@/server/services/marketing/shared";
import { getMarketingSettings } from "@/server/services/marketing/trial";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { MarketingSettingsForm } from "../lead-forms";
import { MarketingTabs, MetaBannerFor, NotInPlan } from "../marketing-shared";
import { CopyLink } from "./copy-link";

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
  const settings = await getMarketingSettings(ctx);
  const canWrite = ctx.access.writable && !ctx.supportSessionId;
  const base = gymJoinUrl(slug, getEnv().APP_URL.replace(/\/$/, ""));
  const qr = await QRCode.toDataURL(`${base}?c=poster`, { margin: 1, width: 220 });

  return (
    <>
      <PageHeader title="Lead forms" description="Your public join page: people book a free trial, and arrive here as leads." />
      <MarketingTabs slug={slug} active="forms" canManage />
      <MetaBannerFor ctx={ctx} />

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader>
            <CardTitle>Join page</CardTitle>
            <CardDescription>
              {settings.joinFormEnabled ? (
                <>
                  Open at{" "}
                  <a href={base} target="_blank" rel="noreferrer" className="text-primary underline-offset-4 hover:underline">
                    {base}
                  </a>
                </>
              ) : (
                "Closed. Visitors see a message asking them to call or visit."
              )}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <MarketingSettingsForm gymSlug={slug} initial={{ joinFormEnabled: settings.joinFormEnabled, trialDays: settings.trialDays }} canWrite={canWrite} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>QR poster</CardTitle>
            <CardDescription>Put it at the front desk or in the window. Scans arrive as “Website join form · poster”.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- a generated data URL */}
            <img src={qr} alt={`QR code for ${base}`} width={160} height={160} className="rounded-lg border bg-white p-1" />
            <Button asChild variant="outline">
              <Link href={`${gymBase(slug)}/marketing/poster`} target="_blank">
                <Printer aria-hidden /> Print poster
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Links for each place</CardTitle>
          <CardDescription>Use a different link in each place so the Overview shows which one brings members. Add &amp;c=offer-name for a campaign.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-3 text-sm">
            {LINKS.map((l) => (
              <li key={l.src} className="grid gap-1 sm:grid-cols-[14rem_1fr] sm:items-center">
                <span className="text-muted-foreground">{l.label}</span>
                <CopyLink url={`${base}?src=${l.src}`} />
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </>
  );
}
