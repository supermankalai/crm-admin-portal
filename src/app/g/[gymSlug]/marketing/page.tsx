import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, IndianRupee, Megaphone, UserPlus, UserRoundCheck } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { StatTile } from "@/components/stat-tile";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/domain/dates";
import { conversionRate, LEAD_ACTIVITY_LABELS, LEAD_SOURCE_LABELS } from "@/domain/marketing";
import { formatMoney } from "@/domain/money";
import { metaOverview } from "@/server/services/marketing/meta/overview";
import { leadFormOptions, marketingOverview } from "@/server/services/marketing/queries";
import { marketingAvailable } from "@/server/services/marketing/shared";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { LeadDialog } from "./lead-forms";
import { MarketingTabs, MetaBannerFor, NotInPlan } from "./marketing-shared";

export const metadata: Metadata = { title: "Marketing" };

const PERIODS = [7, 30, 90] as const;

export default async function MarketingOverviewPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<{ days?: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "leads.view")) return <AccessDenied what="marketing" />;
  const slug = ctx.gym.slug;
  if (!marketingAvailable(ctx)) return <NotInPlan slug={slug} canManageBilling={hasPermission(ctx, "billing.manage")} />;
  const daysParam = Number((await searchParams).days);
  const days = (PERIODS as readonly number[]).includes(daysParam) ? daysParam : 30;
  const [o, options, meta] = await Promise.all([marketingOverview(ctx, { days }), leadFormOptions(ctx), metaOverview(ctx, { days })]);
  const tz = ctx.gym.timezone;
  const canWrite = ctx.access.writable && !ctx.supportSessionId && hasPermission(ctx, "leads.manage");
  const canManage = hasPermission(ctx, "marketing.manage");
  const money = (minor: number | null) => (minor === null ? "—" : formatMoney(minor, ctx.gym.currency));
  const lead = (id: string) => `${gymBase(slug)}/marketing/leads/${id}`;
  const adMoney = (minor: number | null) => (minor === null ? "—" : formatMoney(minor, meta.currency ?? ctx.gym.currency));
  const showMeta = meta.connected || meta.funnel.leads > 0 || meta.campaigns.length > 0;
  const showSpend = meta.spendMinor !== null;

  return (
    <>
      <PageHeader
        title="Marketing"
        description="Enquiries, free trials and who joined — tracked automatically from check-ins and sales."
        actions={canWrite && <LeadDialog gymSlug={slug} staff={options.staff} plans={options.plans} canAssignOthers={canManage} />}
      />
      <MarketingTabs slug={slug} active="overview" canManage={canManage} />
      <MetaBannerFor ctx={ctx} />

      <nav aria-label="Period" className="mb-4 flex gap-2 text-sm">
        {PERIODS.map((p) => (
          <Link key={p} href={`?days=${p}`} aria-current={p === days ? "page" : undefined} className={p === days ? "rounded-md bg-primary px-3 py-1 text-primary-foreground" : "rounded-md border px-3 py-1 hover:bg-muted"}>
            Last {p} days
          </Link>
        ))}
      </nav>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="New leads" value={o.leads} hint={`Last ${days} days`} icon={<UserPlus />} />
        <StatTile label="Trial visits" value={o.trialVisits} hint={`${conversionRate(o.trialVisits, o.leads)}% of leads`} icon={<CalendarCheck />} />
        <StatTile label="Joined" value={o.joined} hint={`${conversionRate(o.joined, o.leads)}% of leads`} icon={<UserRoundCheck />} />
        {o.revenueMinor !== null && <StatTile label="Revenue from new joins" value={money(o.revenueMinor)} hint="First invoice of each new member" icon={<IndianRupee />} />}
      </div>

      {showMeta && (
        <Card className="mt-4 gap-0 pb-0">
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-2">
              <Megaphone className="size-5" aria-hidden /> Facebook &amp; Instagram ads
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 pb-4">
            {meta.currencyDiffers && showSpend && (
              <p className="text-xs text-amber-700 dark:text-amber-400">Ad spend is in {meta.currency} (your ad account&apos;s currency); revenue is in {ctx.gym.currency}.</p>
            )}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {showSpend && <StatTile label="Ad spend" value={adMoney(meta.spendMinor)} hint={`Last ${days} days`} icon={<IndianRupee />} />}
              {showSpend && <StatTile label="Cost per lead" value={adMoney(meta.costPerLeadMinor)} hint={`${meta.funnel.leads} leads from ads`} icon={<UserPlus />} />}
              {showSpend && <StatTile label="Cost per new member" value={adMoney(meta.costPerJoinMinor)} hint={`${meta.funnel.joined} joined`} icon={<UserRoundCheck />} />}
              {meta.revenueOverSpend !== null && <StatTile label="Return on ad spend" value={`${meta.revenueOverSpend.toFixed(1)}×`} hint="First invoices of new members ÷ ad spend" icon={<IndianRupee />} />}
            </div>
            <ol aria-label="Lead-ad funnel" className="grid gap-2 text-sm">
              {([
                ["Leads", meta.funnel.leads],
                ["Contacted", meta.funnel.contacted],
                ["Trial visits", meta.funnel.trialVisits],
                ["Joined", meta.funnel.joined],
              ] as const).map(([label, value]) => (
                <li key={label} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-3">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="h-2 rounded-full bg-muted">
                    <span className="block h-2 rounded-full bg-primary" style={{ width: `${meta.funnel.leads ? Math.round((value / meta.funnel.leads) * 100) : 0}%` }} />
                  </span>
                  <span className="text-right tabular-nums">{value}</span>
                </li>
              ))}
            </ol>
          </CardContent>
          {meta.campaigns.length > 0 && (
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
                {meta.campaigns.map((c) => (
                  <TableRow key={c.campaignId || "none"}>
                    <TableCell className="max-w-64 truncate font-medium">{c.name}</TableCell>
                    {showSpend && <TableCell className="text-right tabular-nums">{adMoney(c.spendMinor)}</TableCell>}
                    <TableCell className="text-right tabular-nums">{c.leads}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.trialVisits}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.joined}</TableCell>
                    {showSpend && <TableCell className="text-right tabular-nums">{adMoney(c.costPerJoinMinor)}</TableCell>}
                    {showSpend && <TableCell className="text-right tabular-nums">{money(c.revenueMinor)}</TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      )}

      <Card className="mt-4 gap-0 pb-0">
        <CardHeader className="pb-4">
          <CardTitle>Where leads come from</CardTitle>
        </CardHeader>
        {o.bySource.length === 0 ? (
          <EmptyState icon={<UserPlus />} title="No leads yet" description="Add walk-ins and calls with Add lead, or open your join page under Lead forms and share the link." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Source</TableHead>
                <TableHead className="text-right">Leads</TableHead>
                <TableHead className="text-right">Trial visits</TableHead>
                <TableHead className="text-right">Joined</TableHead>
                <TableHead className="text-right">Conversion</TableHead>
                {o.revenueMinor !== null && <TableHead className="text-right">Revenue</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {o.bySource.map((s) => (
                <TableRow key={s.source}>
                  <TableCell>
                    <Link href={`${gymBase(slug)}/marketing/leads?view=list&source=${s.source}`} className="font-medium text-primary underline-offset-4 hover:underline">
                      {LEAD_SOURCE_LABELS[s.source]}
                    </Link>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{s.leads}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.trialVisits}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.joined}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.leads ? `${conversionRate(s.joined, s.leads)}%` : "—"}</TableCell>
                  {o.revenueMinor !== null && <TableCell className="text-right tabular-nums">{money(s.revenueMinor)}</TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader>
            <CardTitle>Follow-ups due</CardTitle>
          </CardHeader>
          <CardContent>
            {o.followUps.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing due in the next 24 hours.</p>
            ) : (
              <ul className="divide-y text-sm">
                {o.followUps.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
                    <span>
                      <Link href={lead(f.id)} className="font-medium text-primary underline-offset-4 hover:underline">
                        {f.name}
                      </Link>
                      <span className="text-muted-foreground"> · {f.nextFollowUpNote}</span>
                    </span>
                    <span className={f.overdue ? "font-medium text-destructive" : "text-muted-foreground"}>{f.nextFollowUpAt ? formatDateTime(f.nextFollowUpAt, tz) : ""}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Tracked automatically</CardTitle>
          </CardHeader>
          <CardContent>
            {o.autoFeed.length === 0 ? (
              <p className="text-sm text-muted-foreground">Trial visits and sales show up here as they happen.</p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {o.autoFeed.map((a) => (
                  <li key={a.id} className="grid gap-0.5 border-l-2 border-sky-500 pl-3">
                    <span>
                      <Link href={lead(a.leadId)} className="font-medium text-primary underline-offset-4 hover:underline">
                        {a.name}
                      </Link>{" "}
                      <span className="text-sky-700 dark:text-sky-400">{LEAD_ACTIVITY_LABELS[a.kind]}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {a.body ? `${a.body} · ` : ""}
                      {formatDateTime(a.at, tz)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
