import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatDateTime } from "@/domain/dates";
import { LEAD_SOURCE_LABELS, LEAD_SOURCES, LEAD_STAGE_LABELS, LEAD_STAGES, type LeadSource, type LeadStage } from "@/domain/marketing";
import { formatMoney } from "@/domain/money";
import { leadBoard, leadFormOptions, leadList, type LeadCard, type LeadFilters } from "@/server/services/marketing/queries";
import { marketingAvailable } from "@/server/services/marketing/shared";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { LeadBoard, type BoardCard } from "../board";
import { LeadDialog } from "../lead-forms";
import { Badge } from "@/components/ui/badge";
import { MarketingTabs, MetaBannerFor, NotInPlan, SourceChip, StageBadge } from "../marketing-shared";

export const metadata: Metadata = { title: "Leads" };

type Search = { view?: string; q?: string; source?: string; staff?: string; stage?: string; page?: string };

export default async function LeadsPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<Search> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "leads.view")) return <AccessDenied what="leads" />;
  const slug = ctx.gym.slug;
  if (!marketingAvailable(ctx)) return <NotInPlan slug={slug} canManageBilling={hasPermission(ctx, "billing.manage")} />;
  const sp = await searchParams;
  const list = sp.view === "list";
  const filters: LeadFilters = {
    q: sp.q?.slice(0, 80) || undefined,
    source: (LEAD_SOURCES as readonly string[]).includes(sp.source ?? "") ? (sp.source as LeadSource) : undefined,
    staffId: sp.staff || undefined,
    stage: list && (LEAD_STAGES as readonly string[]).includes(sp.stage ?? "") ? (sp.stage as LeadStage) : undefined,
  };
  const options = await leadFormOptions(ctx);
  const tz = ctx.gym.timezone;
  const canWrite = ctx.access.writable && !ctx.supportSessionId && hasPermission(ctx, "leads.manage");
  const canManage = hasPermission(ctx, "marketing.manage");
  const money = hasPermission(ctx, "dashboard.financials");
  const qs = (over: Partial<Search>) => {
    const p = new URLSearchParams(Object.entries({ ...sp, ...over }).filter(([, v]) => v) as [string, string][]);
    return `?${p.toString()}`;
  };
  const toCard = (c: LeadCard): BoardCard => ({
    id: c.id,
    name: c.name,
    source: c.source,
    assignedTo: c.assignedTo,
    followUp: c.nextFollowUpAt ? formatDateTime(c.nextFollowUpAt, tz) : null,
    overdue: c.overdue,
    autoLabel: c.autoLabel,
    test: c.test,
    amount: money && c.joinedAmountMinor !== null ? formatMoney(c.joinedAmountMinor, ctx.gym.currency) : null,
  });

  return (
    <>
      <PageHeader
        title="Leads"
        description="Drag a card to move it. Trial visits and sales move cards on their own."
        actions={
          <>
            {canManage && hasPermission(ctx, "reports.export") && ctx.plan?.features.csvExport && (
              <Button asChild variant="outline">
                <a href={`/api/g/${slug}/marketing/leads${qs({ view: undefined, page: undefined })}`} download>Export CSV</a>
              </Button>
            )}
            {canWrite && <LeadDialog gymSlug={slug} staff={options.staff} plans={options.plans} canAssignOthers={canManage} />}
          </>
        }
      />
      <MarketingTabs slug={slug} active="leads" canManage={canManage} />
      <MetaBannerFor ctx={ctx} />

      <form className="mb-4 flex flex-wrap items-end gap-2" role="search">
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
          <option value="">Anyone</option>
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
        <span className="ml-auto flex gap-1 text-sm">
          <Link href={qs({ view: undefined, stage: undefined, page: undefined })} aria-current={!list ? "page" : undefined} className={!list ? "rounded-md bg-primary px-3 py-1.5 text-primary-foreground" : "rounded-md border px-3 py-1.5 hover:bg-muted"}>
            Board
          </Link>
          <Link href={qs({ view: "list" })} aria-current={list ? "page" : undefined} className={list ? "rounded-md bg-primary px-3 py-1.5 text-primary-foreground" : "rounded-md border px-3 py-1.5 hover:bg-muted"}>
            List
          </Link>
        </span>
      </form>

      {list ? <ListView ctxSlug={slug} filters={filters} page={Number(sp.page) || 1} tz={tz} qs={qs} ctx={ctx} /> : <BoardView slug={slug} filters={filters} toCard={toCard} canMove={canWrite} ctx={ctx} />}
    </>
  );
}

async function BoardView({ slug, filters, toCard, canMove, ctx }: { slug: string; filters: LeadFilters; toCard: (c: LeadCard) => BoardCard; canMove: boolean; ctx: Awaited<ReturnType<typeof requireGymAccess>> }) {
  const board = await leadBoard(ctx, filters);
  const columns = Object.fromEntries(LEAD_STAGES.map((s) => [s, board[s].map(toCard)])) as Record<LeadStage, BoardCard[]>;
  return <LeadBoard gymSlug={slug} columns={columns} canMove={canMove} />;
}

async function ListView({ ctxSlug, filters, page, tz, qs, ctx }: { ctxSlug: string; filters: LeadFilters; page: number; tz: string; qs: (o: Partial<Search>) => string; ctx: Awaited<ReturnType<typeof requireGymAccess>> }) {
  const r = await leadList(ctx, { ...filters, page });
  if (r.total === 0) return <EmptyState title="No leads match" description="Try another filter, or add a lead." />;
  const pages = Math.ceil(r.total / r.pageSize);
  return (
    <Card className="gap-0 py-0">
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
                <Link href={`${gymBase(ctxSlug)}/marketing/leads/${l.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                  {l.name}
                </Link>
              </TableCell>
              <TableCell>
                <StageBadge stage={l.stage} />
              </TableCell>
              <TableCell>
                <SourceChip source={l.source} />
                {l.test && (
                  <Badge variant="warning" className="ml-1">
                    Test
                  </Badge>
                )}
              </TableCell>
              <TableCell>{l.assignedTo ?? <span className="text-muted-foreground">Unassigned</span>}</TableCell>
              <TableCell className={l.overdue ? "font-medium text-destructive" : undefined}>{l.nextFollowUpAt ? formatDateTime(l.nextFollowUpAt, tz) : "—"}</TableCell>
              <TableCell className="text-muted-foreground">{formatDate(l.createdAt, tz)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between border-t p-3 text-sm">
          <span className="text-muted-foreground">
            Page {r.page} of {pages} · {r.total} leads
          </span>
          <span className="flex gap-2">
            {r.page > 1 && <Link href={qs({ page: String(r.page - 1) })} className="rounded-md border px-3 py-1 hover:bg-muted">Previous</Link>}
            {r.page < pages && <Link href={qs({ page: String(r.page + 1) })} className="rounded-md border px-3 py-1 hover:bg-muted">Next</Link>}
          </span>
        </nav>
      )}
    </Card>
  );
}
