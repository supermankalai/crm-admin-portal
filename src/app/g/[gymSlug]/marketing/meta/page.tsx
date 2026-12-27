import type { Metadata } from "next";
import type { CSSProperties, ReactNode } from "react";
import { AlertTriangle, PlugZap } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { FigureStrip, type Figure } from "@/components/figure-strip";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/domain/dates";
import { formatMoney, formatMoneyFigure } from "@/domain/money";
import { metaStatus } from "@/server/services/marketing/meta/connect";
import { metaOverview } from "@/server/services/marketing/meta/overview";
import { marketingAvailable } from "@/server/services/marketing/shared";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { cn } from "@/lib/utils";
import { MetaBanner, NotInPlan } from "../marketing-shared";
import { DatasetPicker, DisconnectButton, RefreshSpendButton } from "./meta-actions";

export const metadata: Metadata = { title: "Meta ads" };

const ERRORS: Record<string, string> = {
  cancelled: "You cancelled the Meta window.",
  expired: "That link expired. Try Connect again.",
  meta: "Meta didn't answer. Try again in a minute.",
  unavailable: "Meta connect isn't set up on this server yet.",
  not_allowed: "Only owners and managers can connect Meta.",
};

const SHARED = [
  "New leads from your Facebook and Instagram lead-ad forms, as they arrive",
  "Each lead's stage (contacted, trial booked, visited, joined) goes back to Meta, so it shows your ads to more people like those who join",
  "Daily spend per ad, to show cost per lead and per new member",
];

const PERIODS = [7, 30, 90] as const;

export default async function MetaAdsPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<{ error?: string; days?: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "leads.view")) return <AccessDenied what="marketing" />;
  const slug = ctx.gym.slug;
  if (!marketingAvailable(ctx)) return <NotInPlan slug={slug} canManageBilling={hasPermission(ctx, "billing.manage")} />;
  const sp = await searchParams;
  const error = ERRORS[sp.error ?? ""];
  const days = (PERIODS as readonly number[]).includes(Number(sp.days)) ? Number(sp.days) : 30;
  const [s, perf] = await Promise.all([metaStatus(ctx), metaOverview(ctx, { days })]);
  const c = s.connection;
  const tz = ctx.gym.timezone;
  const canManage = hasPermission(ctx, "marketing.manage");
  const canWrite = canManage && ctx.access.writable && !ctx.supportSessionId;
  const connectHref = `/api/g/${slug}/marketing/meta/connect`;
  const live = c && c.status !== "DISCONNECTED";
  const when = (d: Date | null) => (d ? formatDateTime(d, tz) : "Not yet");

  const adCurrency = perf.currency ?? ctx.gym.currency;
  const showPerf = perf.connected || perf.funnel.leads > 0 || perf.campaigns.length > 0;
  const showSpend = perf.spendMinor !== null;
  const notYet = <span className="text-muted-foreground">None yet</span>;
  const adMoney = (minor: number | null) => (minor === null ? notYet : formatMoney(minor, adCurrency));
  const figures: Figure[] = [];
  if (showSpend) {
    figures.push({ label: "Ad spend", value: formatMoneyFigure(perf.spendMinor!, adCurrency), hint: `Last ${days} days`, lead: true });
    figures.push({ label: "Cost per lead", value: perf.costPerLeadMinor === null ? "None yet" : formatMoneyFigure(perf.costPerLeadMinor, adCurrency), hint: `${perf.funnel.leads} ${perf.funnel.leads === 1 ? "lead" : "leads"} from ads` });
    figures.push({ label: "Cost per new member", value: perf.costPerJoinMinor === null ? "None yet" : formatMoneyFigure(perf.costPerJoinMinor, adCurrency), hint: `${perf.funnel.joined} joined` });
    if (perf.revenueOverSpend !== null) figures.push({ label: "Return on ad spend", value: `${perf.revenueOverSpend.toFixed(1)}×`, hint: "First invoices of new members, divided by ad spend" });
  }
  const funnel = [
    ["Leads", perf.funnel.leads],
    ["Contacted", perf.funnel.contacted],
    ["Trial visits", perf.funnel.trialVisits],
    ["Joined", perf.funnel.joined],
  ] as const;

  return (
    <>
      <PageHeader title="Meta ads" description="Leads from Facebook and Instagram lead ads arrive here on their own, and Meta learns who joins." />
      <MetaBanner slug={slug} status={c?.status ?? null} reason={c?.statusReason ?? null} hideLink />

      {error && (
        <p role="alert" className="mb-4 flex items-center gap-2 rounded-[16px] border border-bad/40 bg-bad/5 px-4 py-3 text-sm text-bad-text">
          <AlertTriangle className="size-4 shrink-0" aria-hidden /> {error}
        </p>
      )}

      {showPerf && (
        <section aria-labelledby="ads-title" className="mb-10">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="ads-title" className="type-section">
                Facebook &amp; Instagram ads
              </h2>
              <p className="mt-1 text-[13px] text-muted-foreground">What the ads cost and who they brought in, last {days} days. Test leads don&apos;t count.</p>
            </div>
            <Segmented label="Period" items={PERIODS.map((p) => ({ key: String(p), label: `Last ${p} days`, href: `?days=${p}` }))} active={String(days)} className="min-w-0" />
          </div>
          {perf.currencyDiffers && showSpend && (
            <StatusDot tone="warn" className="mb-3 text-sm whitespace-normal">
              Ad spend is in {perf.currency} (your ad account&apos;s currency), revenue is in {ctx.gym.currency}.
            </StatusDot>
          )}
          {figures.length > 0 && <FigureStrip items={figures} className="mb-4" />}
          <div className={cn("grid items-start gap-4 [&>*]:min-w-0", perf.campaigns.length > 0 && "lg:grid-cols-3")}>
            <Panel title="From lead to member" description="Leads from lead ads, and how far they got.">
              <ol aria-label="Lead-ad funnel" className="grid gap-4 text-sm">
                {funnel.map(([label, value], i) => (
                  <li key={label} className="grid gap-1.5">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="text-muted-foreground">{label}</span>
                      <span className="font-medium tabular-nums">{value.toLocaleString("en-IN")}</span>
                    </span>
                    <span aria-hidden className="block h-2 overflow-hidden rounded-full bg-foreground/10">
                      <span
                        className={cn("block h-full animate-bar-reveal rounded-full", label === "Joined" ? "bg-good" : "bg-foreground/70")}
                        style={{ width: `${perf.funnel.leads ? Math.round((value / perf.funnel.leads) * 100) : 0}%`, "--i": i } as CSSProperties}
                      />
                    </span>
                  </li>
                ))}
              </ol>
            </Panel>

            {perf.campaigns.length > 0 && (
              <Panel title="Campaigns" description="Biggest spend first." body="flush" className="lg:col-span-2">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>Campaign</TableHead>
                        {showSpend && <TableHead className="text-right">Spend</TableHead>}
                        <TableHead className="text-right">Leads</TableHead>
                        <TableHead className="text-right">Trial visits</TableHead>
                        <TableHead className="text-right">Joined</TableHead>
                        {showSpend && <TableHead className="text-right">Cost per join</TableHead>}
                        {showSpend && <TableHead className="text-right">Revenue</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {perf.campaigns.map((row) => (
                        <TableRow key={row.campaignId || "none"}>
                          <TableCell className="max-w-64 truncate font-medium">{row.name}</TableCell>
                          {showSpend && <TableCell className="text-right tabular-nums">{adMoney(row.spendMinor)}</TableCell>}
                          <TableCell className="text-right tabular-nums">{row.leads}</TableCell>
                          <TableCell className="text-right tabular-nums">{row.trialVisits}</TableCell>
                          <TableCell className="text-right tabular-nums">{row.joined}</TableCell>
                          {showSpend && <TableCell className="text-right tabular-nums">{adMoney(row.costPerJoinMinor)}</TableCell>}
                          {showSpend && <TableCell className="text-right tabular-nums">{row.revenueMinor === null ? notYet : formatMoney(row.revenueMinor, ctx.gym.currency)}</TableCell>}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </Panel>
            )}
          </div>
        </section>
      )}

      {!live ? (
        <Panel title="Connect Facebook and Instagram" description="Connect once. There's nothing to copy or download.">
          <p className="mb-2 text-[13px] text-muted-foreground">GymPilot gets:</p>
          <ul className="mb-5 grid gap-2 text-sm">
            {SHARED.map((t) => (
              <li key={t} className="flex gap-2.5">
                <span aria-hidden className="mt-[7px] size-[6px] shrink-0 rounded-full bg-foreground/40" />
                {t}
              </li>
            ))}
          </ul>
          {!s.configured ? (
            <p className="text-sm text-muted-foreground">Meta connect isn&apos;t set up on this server yet. Ask the GymPilot team to turn it on.</p>
          ) : canWrite ? (
            <div>
              <Button asChild>
                <a href={connectHref}>
                  <PlugZap aria-hidden /> Connect
                </a>
              </Button>
              <p className="mt-2 text-xs text-muted-foreground">You&apos;ll sign in with Facebook and choose your Page and ad account. You need to be an admin of the Page.</p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">An owner or manager can connect it.</p>
          )}
        </Panel>
      ) : (
        <section aria-labelledby="conn-title">
          <h2 id="conn-title" className="type-section mb-3">
            Connection
          </h2>
          <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <Panel
              title={c.pageName}
              description={c.instagramUsername ? `Facebook Page and Instagram @${c.instagramUsername}` : "Facebook Page"}
              action={c.status === "CONNECTED" ? <StatusDot tone="good">Connected</StatusDot> : <StatusDot tone="bad">Needs reconnecting</StatusDot>}
            >
              <dl className="-my-3 divide-y">
                <Row label="Ad account">{c.adAccountName ? `${c.adAccountName} (${c.adAccountCurrency})` : <span className="text-muted-foreground">Not chosen, so ad spend isn&apos;t tracked</span>}</Row>
                <Row label="Dataset">
                  {c.datasetName ?? (
                    <span className="grid gap-2">
                      <span className="text-muted-foreground">Not chosen. Stages wait until you choose one.</span>
                      {canWrite && c.status === "CONNECTED" && c.adAccountId && <DatasetPicker gymSlug={slug} />}
                    </span>
                  )}
                </Row>
                <Row label="Connected on">{formatDateTime(c.connectedAt, tz)}</Row>
                <Row label="Last lead">{when(c.lastLeadAt)}</Row>
                <Row label="Last checked">{c.importFrom ? "Bringing in the last 30 days…" : when(c.lastPollAt)}</Row>
                <Row label="Ad spend synced">
                  <span className="flex flex-wrap items-center gap-2">
                    {when(c.lastSpendSyncAt)}
                    {canWrite && c.status === "CONNECTED" && c.adAccountId && <RefreshSpendButton gymSlug={slug} />}
                  </span>
                </Row>
              </dl>
              {canWrite && (
                <div className="mt-5 flex flex-wrap gap-2 border-t pt-5">
                  {s.configured && (
                    <Button asChild size="sm" variant="outline">
                      <a href={connectHref}>Reconnect</a>
                    </Button>
                  )}
                  <DisconnectButton gymSlug={slug} pageName={c.pageName} />
                </div>
              )}
            </Panel>

            <div className="grid gap-4">
              <Panel title="This week">
                <dl className="-my-3 divide-y">
                  <Count label="Leads from lead ads" value={s.counts.leadsThisWeek} />
                  <Count label="Stages sent to Meta" value={s.counts.sentThisWeek} />
                  <Count label="Waiting to send" value={s.counts.waitingToSend} />
                  <Count label="Couldn't send" value={s.counts.failedThisWeek} tone={s.counts.failedThisWeek > 0 ? "bad" : undefined} />
                  <Count label="Skipped (no phone number)" value={s.counts.skippedThisWeek} muted />
                </dl>
              </Panel>
              <Panel title="Lead forms" description="Every form on the Page sends its leads here. New forms are picked up within the hour.">
                {s.forms.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No lead forms yet. Create one in Meta Ads Manager when you make a lead ad.</p>
                ) : (
                  <ul className="-my-3 divide-y text-sm">
                    {s.forms.map((f) => (
                      <li key={f.id} className="flex items-center justify-between gap-3 py-3">
                        <span className="min-w-0 truncate">{f.name}</span>
                        {f.status === "ACTIVE" ? <StatusDot tone="good">Active</StatusDot> : <StatusDot tone="neutral">{f.status.charAt(0) + f.status.slice(1).toLowerCase()}</StatusDot>}
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
          </div>
        </section>
      )}
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] items-baseline gap-3 py-3 text-sm">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function Count({ label, value, tone, muted }: { label: string; value: number; tone?: "bad"; muted?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3 py-3 text-sm", muted && "text-muted-foreground")}>
      <dt>{label}</dt>
      <dd className={cn("font-medium tabular-nums", tone === "bad" && "text-bad-text")}>{value.toLocaleString("en-IN")}</dd>
    </div>
  );
}
