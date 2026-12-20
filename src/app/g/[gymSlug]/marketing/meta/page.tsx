import type { Metadata } from "next";
import { AlertTriangle, Megaphone, PlugZap } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/domain/dates";
import { metaStatus } from "@/server/services/marketing/meta/connect";
import { marketingAvailable } from "@/server/services/marketing/shared";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { MarketingTabs, MetaBanner, NotInPlan } from "../marketing-shared";
import { DatasetPicker, DisconnectButton, RefreshSpendButton } from "./meta-actions";

export const metadata: Metadata = { title: "Meta ads" };

const ERRORS: Record<string, string> = {
  cancelled: "You cancelled the Meta window.",
  expired: "That link expired — try Connect again.",
  meta: "Meta didn't answer — try again in a minute.",
  unavailable: "Meta connect isn't set up on this server yet.",
  not_allowed: "Only owners and managers can connect Meta.",
};

const SHARED = [
  "New leads from your Facebook and Instagram lead-ad forms, as they arrive",
  "Each lead's stage (contacted, trial booked, visited, joined) goes back to Meta, so it shows your ads to more people like those who join",
  "Daily spend per ad, to show cost per lead and per new member",
];

export default async function MetaAdsPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<{ error?: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "leads.view")) return <AccessDenied what="marketing" />;
  const slug = ctx.gym.slug;
  if (!marketingAvailable(ctx)) return <NotInPlan slug={slug} canManageBilling={hasPermission(ctx, "billing.manage")} />;
  const error = ERRORS[(await searchParams).error ?? ""];
  const s = await metaStatus(ctx);
  const c = s.connection;
  const tz = ctx.gym.timezone;
  const canManage = hasPermission(ctx, "marketing.manage");
  const canWrite = canManage && ctx.access.writable && !ctx.supportSessionId;
  const connectHref = `/api/g/${slug}/marketing/meta/connect`;
  const live = c && c.status !== "DISCONNECTED";
  const when = (d: Date | null) => (d ? formatDateTime(d, tz) : "Not yet");

  return (
    <>
      <PageHeader title="Meta ads" description="Leads from Facebook and Instagram lead ads arrive here on their own, and Meta learns who joins." />
      <MarketingTabs slug={slug} active="meta" canManage={canManage} />
      <MetaBanner slug={slug} status={c?.status ?? null} reason={c?.statusReason ?? null} hideLink />

      {error && (
        <p role="alert" className="mb-4 flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          <AlertTriangle className="size-4 shrink-0" aria-hidden /> {error}
        </p>
      )}

      {!live ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <PlugZap className="size-5" aria-hidden /> Connect Facebook &amp; Instagram
            </CardTitle>
            <CardDescription>Connect once; there&apos;s nothing to copy or download.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <ul className="grid gap-1 text-sm">
              {SHARED.map((t) => (
                <li key={t} className="flex gap-2">
                  <span aria-hidden>•</span> {t}
                </li>
              ))}
            </ul>
            {!s.configured ? (
              <p className="text-sm text-muted-foreground">Meta connect isn&apos;t set up on this server yet. Ask the GymPilot team to turn it on.</p>
            ) : canWrite ? (
              <div>
                <a href={connectHref} className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                  <PlugZap className="size-4" aria-hidden /> Connect
                </a>
                <p className="mt-2 text-xs text-muted-foreground">You&apos;ll sign in with Facebook and choose your Page and ad account. You need to be an admin of the Page.</p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">An owner or manager can connect it.</p>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                {c.pageName}
                {c.status === "CONNECTED" ? <Badge variant="success">Connected</Badge> : <Badge variant="danger">Needs reconnecting</Badge>}
              </CardTitle>
              <CardDescription>{c.instagramUsername ? `Facebook Page and Instagram @${c.instagramUsername}` : "Facebook Page"}</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Ad account</dt>
                <dd>{c.adAccountName ? `${c.adAccountName} (${c.adAccountCurrency})` : "Not chosen — ad spend isn't tracked"}</dd>
                <dt className="text-muted-foreground">Dataset</dt>
                <dd>
                  {c.datasetName ?? (
                    <span className="grid gap-2">
                      <span>Not chosen — stages wait until you choose one</span>
                      {canWrite && c.status === "CONNECTED" && c.adAccountId && <DatasetPicker gymSlug={slug} />}
                    </span>
                  )}
                </dd>
                <dt className="text-muted-foreground">Connected</dt>
                <dd>{formatDateTime(c.connectedAt, tz)}</dd>
                <dt className="text-muted-foreground">Last lead</dt>
                <dd>{when(c.lastLeadAt)}</dd>
                <dt className="text-muted-foreground">Last checked</dt>
                <dd>{c.importFrom ? "Bringing in the last 30 days…" : when(c.lastPollAt)}</dd>
                <dt className="text-muted-foreground">Ad spend synced</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  {when(c.lastSpendSyncAt)}
                  {canWrite && c.status === "CONNECTED" && c.adAccountId && <RefreshSpendButton gymSlug={slug} />}
                </dd>
              </dl>
              {canWrite && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {s.configured && (
                    <a href={connectHref} className="inline-flex h-8 items-center gap-2 rounded-md border px-3 text-sm font-medium hover:bg-muted">
                      Reconnect
                    </a>
                  )}
                  <DisconnectButton gymSlug={slug} pageName={c.pageName} />
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4">
            <Card>
              <CardHeader>
                <CardTitle>This week</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
                  <dt>Leads from lead ads</dt>
                  <dd className="text-right tabular-nums">{s.counts.leadsThisWeek}</dd>
                  <dt>Stages sent to Meta</dt>
                  <dd className="text-right tabular-nums">{s.counts.sentThisWeek}</dd>
                  <dt>Waiting to send</dt>
                  <dd className="text-right tabular-nums">{s.counts.waitingToSend}</dd>
                  <dt>Couldn&apos;t send</dt>
                  <dd className="text-right tabular-nums">{s.counts.failedThisWeek}</dd>
                  <dt className="text-muted-foreground">Skipped (no phone number)</dt>
                  <dd className="text-right tabular-nums text-muted-foreground">{s.counts.skippedThisWeek}</dd>
                </dl>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Megaphone className="size-5" aria-hidden /> Lead forms
                </CardTitle>
                <CardDescription>Every form on the Page sends its leads here. New forms are picked up within the hour.</CardDescription>
              </CardHeader>
              <CardContent>
                {s.forms.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No lead forms yet. Create one in Meta Ads Manager when you make a lead ad.</p>
                ) : (
                  <ul className="divide-y text-sm">
                    {s.forms.map((f) => (
                      <li key={f.id} className="flex items-center justify-between gap-2 py-2">
                        <span className="min-w-0 truncate">{f.name}</span>
                        <Badge variant={f.status === "ACTIVE" ? "secondary" : "outline"}>{f.status === "ACTIVE" ? "Active" : f.status.toLowerCase()}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
