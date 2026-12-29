import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import type { CSSProperties } from "react";
import Link from "next/link";
import { UserPlus } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ShareBar } from "@/components/charts/share-bar";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Segmented } from "@/components/ui/segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatDateTime } from "@/domain/dates";
import { conversionText, followUpWhen, leadAge, leadGoalLine } from "@/domain/leads-view";
import { conversionRate, LEAD_ACTIVITY_LABELS, LEAD_SOURCE_LABELS, LEAD_SOURCES, LEAD_STAGE_LABELS, LEAD_STAGES, type LeadSource, type LeadStage } from "@/domain/marketing";
import { formatMoney, formatMoneyFigure } from "@/domain/money";
import { foldShares } from "@/domain/shares";
import { cn } from "@/lib/utils";
import { leadBoard, leadFormOptions, leadList, marketingOverview, type LeadCard, type LeadFilters } from "@/server/services/marketing/queries";
import { marketingAvailable } from "@/server/services/marketing/shared";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import type { TenantContext } from "@/server/tenant/types";
import { LeadBoard, type BoardCard } from "./board";
import { LeadDialog } from "./lead-forms";
import { MetaBannerFor, NotInPlan, SourceDot, StageDot } from "./marketing-shared";

export const metadata: Metadata = { title: "Leads" };

const PERIODS = [7, 30, 90] as const;
const LINK = "font-medium underline-offset-4 hover:underline";

type Search = { days?: string; view?: string; q?: string; source?: string; staff?: string; stage?: string; page?: string };

/** The Leads page: how the period went, the lead board (or list), and what needs doing. */
export default async function LeadsPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<Search> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "leads.view")) return <AccessDenied what="marketing" />;
  const slug = ctx.gym.slug;
  if (!marketingAvailable(ctx)) return <NotInPlan slug={slug} canManageBilling={hasPermission(ctx, "billing.manage")} />;
  const sp = await searchParams;
  const days = (PERIODS as readonly number[]).includes(Number(sp.days)) ? Number(sp.days) : 30;
  const list = sp.view === "list";
  const filters: LeadFilters = {
    q: sp.q?.slice(0, 80) || undefined,
    source: (LEAD_SOURCES as readonly string[]).includes(sp.source ?? "") ? (sp.source as LeadSource) : undefined,
    staffId: sp.staff || undefined,
    stage: list && (LEAD_STAGES as readonly string[]).includes(sp.stage ?? "") ? (sp.stage as LeadStage) : undefined,
  };
  const [o, options] = await Promise.all([marketingOverview(ctx, { days }), leadFormOptions(ctx)]);
  const tz = ctx.gym.timezone;
  const currency = ctx.gym.currency;
  const canWrite = ctx.access.writable && !ctx.supportSessionId && hasPermission(ctx, "leads.manage");
  const canManage = hasPermission(ctx, "marketing.manage");
  const showMoney = o.revenueMinor !== null;
  const base = `${gymBase(slug)}/marketing`;
  const lead = (id: string) => `${base}/leads/${id}`;
  const qs = (over: Partial<Search>) => {
    const q = new URLSearchParams(Object.entries({ ...sp, ...over }).filter(([, v]) => v) as [string, string][]);
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  const filtered = !!(filters.q || filters.source || filters.staffId || filters.stage);
  const now = new Date();
  const toCard = (c: LeadCard): BoardCard => ({
    id: c.id,
    name: c.name,
    source: c.source,
    assignedTo: c.assignedTo,
    followUp: c.nextFollowUpAt ? followUpWhen(c.nextFollowUpAt, now, tz) : null,
    overdue: c.overdue,
    autoLabel: c.autoLabel,
    test: c.test,
    amount: showMoney && c.joinedAmountMinor !== null ? formatMoney(c.joinedAmountMinor, currency) : null,
    goalLine: leadGoalLine(c.goal, c.preferredTime),
    age: leadAge(c.createdAt, now, tz),
  });

  const figures: { label: string; value: string; note?: string; hint?: string }[] = [
    { label: "New leads", value: o.leads.toLocaleString("en-IN"), hint: `Last ${days} days` },
    { label: "Trial visits", value: o.trialVisits.toLocaleString("en-IN"), hint: o.leads > 0 ? `${conversionRate(o.trialVisits, o.leads)}% of leads` : undefined },
    { label: "Joined", value: o.joined.toLocaleString("en-IN"), note: o.leads > 0 ? `${conversionRate(o.joined, o.leads)}% of leads` : undefined },
    ...(o.revenueMinor !== null ? [{ label: "Revenue from new joins", value: formatMoneyFigure(o.revenueMinor, currency), hint: "First invoice of each new member" }] : []),
  ];
  const sources = foldShares(o.bySource.map((s) => ({ key: s.source, label: LEAD_SOURCE_LABELS[s.source], value: s.leads })));

  return (
    <>
      <PageHeader
        title="Leads"
        description="Enquiries, free trials and who joined, tracked automatically from check-ins and sales."
        actions={
          <>
            {canManage && hasPermission(ctx, "reports.export") && ctx.plan?.features.csvExport && (
              <Button asChild variant="outline">
                <a href={`/api/g/${slug}/marketing/leads?${new URLSearchParams(Object.entries({ q: sp.q, source: sp.source, staff: sp.staff, stage: list ? sp.stage : undefined }).filter(([, v]) => v) as [string, string][])}`} download>
                  Export CSV
                </a>
              </Button>
            )}
            {canWrite && <LeadDialog gymSlug={slug} timezone={tz} staff={options.staff} plans={options.plans} canAssignOthers={canManage} autoFirstReply={options.autoFirstReply} />}
          </>
        }
      />
      <MetaBannerFor ctx={ctx} />

      <Segmented label="Period" items={PERIODS.map((p) => ({ key: String(p), label: `Last ${p} days`, href: qs({ days: String(p), page: undefined }) }))} active={String(days)} className="mb-4 min-w-0" />

      <section
        aria-label={`Leads in the last ${days} days`}
        className="mb-10 grid grid-cols-2 gap-px overflow-hidden rounded-[22px] border bg-border shadow-card lg:grid-cols-[repeat(var(--k),minmax(0,1fr))_minmax(0,1.9fr)]"
        style={{ "--k": figures.length } as CSSProperties}
      >
        {figures.map((f, i) => (
          <div key={f.label} className={cn("animate-rise-in min-w-0 bg-card px-6 py-5", i === 0 && figures.length % 2 === 1 && "col-span-2 lg:col-span-1")} style={{ "--i": i } as CSSProperties}>
            <p className="type-label text-muted-foreground">{f.label}</p>
            <p className="mt-3 flex flex-wrap items-baseline gap-x-2.5">
              <span className={cn("type-fig truncate", i === 0 ? "text-[2.5rem]" : "text-[2rem]")}>{f.value}</span>
              {f.note && <span className="text-sm font-medium text-good-text">{f.note}</span>}
            </p>
            {f.hint && <p className="mt-2 text-xs text-muted-foreground">{f.hint}</p>}
          </div>
        ))}
        <div className="animate-rise-in col-span-2 min-w-0 bg-card px-6 py-5 lg:col-span-1" style={{ "--i": figures.length } as CSSProperties}>
          <p className="type-label mb-4 text-muted-foreground">Where leads come from</p>
          <ShareBar items={sources.map((s) => ({ ...s, display: s.value.toLocaleString("en-IN") }))} emptyText="No leads in this period." />
        </div>
      </section>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="type-section">{list ? "All leads" : "Lead board"}</h2>
          {!list && <p className="mt-1 text-[13px] text-muted-foreground">Drag a card to move it. Trial visits and sales move cards on their own.</p>}
        </div>
        <Segmented
          label="View"
          items={[
            { key: "board", label: "Board", href: qs({ view: undefined, stage: undefined, page: undefined }) },
            { key: "list", label: "List", href: qs({ view: "list" }) },
          ]}
          active={list ? "list" : "board"}
        />
      </div>
      <form className="mb-4 flex flex-wrap items-end gap-2" role="search" action={base}>
        {sp.days && <input type="hidden" name="days" value={days} />}
        {list && <input type="hidden" name="view" value="list" />}
        <Input name="q" defaultValue={sp.q ?? ""} placeholder="Search name or email" className="w-56" aria-label="Search leads" />
        <NativeSelect name="source" defaultValue={filters.source ?? ""} className="w-auto" aria-label="Source">
          <option value="">All sources</option>
          {LEAD_SOURCES.map((s) => (
            <option key={s} value={s}>
              {LEAD_SOURCE_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="staff" defaultValue={sp.staff ?? ""} className="w-auto" aria-label="Assigned to">
          <option value="">Handled by anyone</option>
          <option value="none">Unassigned</option>
          {options.staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
        {list && (
          <NativeSelect name="stage" defaultValue={filters.stage ?? ""} className="w-auto" aria-label="Stage">
            <option value="">All stages</option>
            {LEAD_STAGES.map((s) => (
              <option key={s} value={s}>
                {LEAD_STAGE_LABELS[s]}
              </option>
            ))}
          </NativeSelect>
        )}
        <Button type="submit" variant="outline">
          Filter
        </Button>
        {filtered && (
          <Button asChild variant="ghost">
            <Link href={qs({ q: undefined, source: undefined, staff: undefined, stage: undefined, page: undefined })}>Clear</Link>
          </Button>
        )}
      </form>

      {list ? <ListView base={base} filters={filters} page={Number(sp.page) || 1} tz={tz} qs={qs} ctx={ctx} /> : <BoardView slug={slug} filters={filters} toCard={toCard} canMove={canWrite} ctx={ctx} />}

      <div className="mt-10 grid grid-cols-1 gap-4">
        <Panel title="By source" description={`Last ${days} days`} body="flush">
          {o.bySource.length === 0 ? (
            <EmptyState icon={<UserPlus />} title="No leads yet" description="Add walk-ins and calls with Add lead, or open your join page under Lead forms and share the link." />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Source</TableHead>
                    <TableHead className="text-right">Leads</TableHead>
                    <TableHead className="text-right">Trial visits</TableHead>
                    <TableHead className="text-right">Joined</TableHead>
                    <TableHead className="text-right">Conversion</TableHead>
                    {showMoney && <TableHead className="text-right">Revenue</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {o.bySource.map((s) => (
                    <TableRow key={s.source}>
                      <TableCell>
                        <Link href={qs({ view: "list", source: s.source, stage: undefined, page: undefined })} className={LINK}>
                          {LEAD_SOURCE_LABELS[s.source]}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{s.leads}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.trialVisits}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.joined}</TableCell>
                      <TableCell className={cn("text-right tabular-nums", s.leads === 0 && "text-muted-foreground")}>{conversionText(s.joined, s.leads)}</TableCell>
                      {showMoney && <TableCell className="text-right tabular-nums">{s.revenueMinor === null ? <span className="text-muted-foreground">None</span> : formatMoney(s.revenueMinor, currency)}</TableCell>}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Panel>

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <Panel title="Follow-ups due" description="Overdue and the next 24 hours.">
            {o.followUps.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing due in the next 24 hours.</p>
            ) : (
              <ul className="-my-3 divide-y text-sm">
                {o.followUps.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                    <span className="min-w-0">
                      <Link href={lead(f.id)} className={LINK}>
                        {f.name}
                      </Link>
                      {f.nextFollowUpNote && <span className="text-muted-foreground">, {f.nextFollowUpNote}</span>}
                    </span>
                    {f.nextFollowUpAt && <StatusDot tone={f.overdue ? "bad" : "warn"}>{f.overdue ? `Overdue, ${formatDateTime(f.nextFollowUpAt, tz)}` : formatDateTime(f.nextFollowUpAt, tz)}</StatusDot>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Tracked automatically" description="Trial visits and sales move leads on their own.">
            {o.autoFeed.length === 0 ? (
              <p className="text-sm text-muted-foreground">Trial visits and sales show up here as they happen.</p>
            ) : (
              <ul className="-my-3 divide-y text-sm">
                {o.autoFeed.map((a) => (
                  <li key={a.id} className="grid gap-1 py-3">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Link href={lead(a.leadId)} className={LINK}>
                        {a.name}
                      </Link>
                      <StatusDot tone="info">{LEAD_ACTIVITY_LABELS[a.kind]}</StatusDot>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {a.body ? `${a.body}, ` : ""}
                      {formatDateTime(a.at, tz)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}

async function BoardView({ slug, filters, toCard, canMove, ctx }: { slug: string; filters: LeadFilters; toCard: (c: LeadCard) => BoardCard; canMove: boolean; ctx: TenantContext }) {
  const board = await leadBoard(ctx, filters);
  const columns = Object.fromEntries(LEAD_STAGES.map((s) => [s, board[s].map(toCard)])) as Record<LeadStage, BoardCard[]>;
  return <LeadBoard gymSlug={slug} columns={columns} canMove={canMove} />;
}

async function ListView({ base, filters, page, tz, qs, ctx }: { base: string; filters: LeadFilters; page: number; tz: string; qs: (o: Partial<Search>) => string; ctx: TenantContext }) {
  const r = await leadList(ctx, { ...filters, page });
  if (r.total === 0)
    return (
      <Panel>
        <EmptyState title="No leads match" description="Try another filter, or add a lead." />
      </Panel>
    );
  const pages = Math.ceil(r.total / r.pageSize);
  return (
    <Panel body="flush">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Name</TableHead>
              <TableHead>Stage</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Assigned to</TableHead>
              <TableHead>Next follow-up</TableHead>
              <TableHead>Added</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.rows.map((l) => (
              <TableRow key={l.id}>
                <TableCell>
                  <Link href={`${base}/leads/${l.id}`} className={LINK}>
                    {l.name}
                  </Link>
                </TableCell>
                <TableCell>
                  <StageDot stage={l.stage} />
                </TableCell>
                <TableCell>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <SourceDot source={l.source} />
                    {l.test && <StatusDot tone="warn">Test lead</StatusDot>}
                  </span>
                </TableCell>
                <TableCell>{l.assignedTo ?? <span className="text-muted-foreground">Unassigned</span>}</TableCell>
                <TableCell>
                  {l.nextFollowUpAt ? l.overdue ? <StatusDot tone="bad">Overdue, {formatDateTime(l.nextFollowUpAt, tz)}</StatusDot> : formatDateTime(l.nextFollowUpAt, tz) : <span className="text-muted-foreground">None</span>}
                </TableCell>
                <TableCell className="text-muted-foreground">{formatDate(l.createdAt, tz)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between border-t px-5 py-3 text-sm sm:px-6">
          <span className="text-muted-foreground">
            Page {r.page} of {pages}, {r.total} leads
          </span>
          <span className="flex gap-2">
            {r.page > 1 && (
              <Button asChild variant="outline" size="sm">
                <Link href={qs({ page: String(r.page - 1) })}>Previous</Link>
              </Button>
            )}
            {r.page < pages && (
              <Button asChild variant="outline" size="sm">
                <Link href={qs({ page: String(r.page + 1) })}>Next</Link>
              </Button>
            )}
          </span>
        </nav>
      )}
    </Panel>
  );
}
