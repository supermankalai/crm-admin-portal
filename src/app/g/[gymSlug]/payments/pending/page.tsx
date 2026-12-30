import type { Metadata } from "next";
import { Download, HandCoins, Search } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { FigureStrip } from "@/components/figure-strip";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { DUE_SOON_DAYS, DUES_SORTS, DUES_VIEW_LABELS, DUES_VIEWS, type DuesSort, type DuesView } from "@/domain/dues";
import { formatMoneyFigure } from "@/domain/money";
import { gymBase } from "@/lib/gym-url";
import { listDues } from "@/server/services/billing/dues";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { DuesTable } from "./dues-table";
import { SortSelect } from "./sort-select";

export const metadata: Metadata = { title: "Pending payments" };

type Search = { view?: string; sort?: string; q?: string };

/** A query string from the set values only. */
function qs(params: Record<string, string | undefined>): string {
  const s = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString();
  return s ? `?${s}` : "";
}

export default async function PendingPaymentsPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<Search> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "payments.view")) return <AccessDenied what="pending payments" />;
  const sp = await searchParams;
  const view: DuesView = (DUES_VIEWS as readonly string[]).includes(sp.view ?? "") ? (sp.view as DuesView) : "all";
  const sort: DuesSort = Object.hasOwn(DUES_SORTS, sp.sort ?? "") ? (sp.sort as DuesSort) : "overdue";
  const q = (sp.q ?? "").trim().slice(0, 100);
  const d = await listDues(ctx, { view, sort, q });

  const slug = ctx.gym.slug;
  const base = gymBase(slug);
  const page = `${base}/payments/pending`;
  const currency = ctx.gym.currency;
  const fig = (minor: number) => formatMoneyFigure(minor, currency);
  const keepSort = sort === "overdue" ? undefined : sort;
  const canExport = hasPermission(ctx, "reports.export") && !!ctx.plan?.features.csvExport;
  const canRecord = hasPermission(ctx, "payments.record") && ctx.access.writable && !ctx.supportSessionId;
  const t = d.totals;

  return (
    <>
      <PageHeader
        title="Pending payments"
        actions={
          canExport &&
          d.rows.length > 0 && (
            <Button asChild variant="outline">
              <a href={`/api/g/${slug}/dues/export${qs({ view: view === "all" ? undefined : view, sort: keepSort, q: q || undefined })}`} download>
                <Download aria-hidden /> Export
              </a>
            </Button>
          )
        }
      />

      {t.members > 0 && (
        <FigureStrip
          className="mb-6"
          items={[
            { label: "Pending in all", value: fig(t.pendingMinor), hint: `from ${t.members} ${t.members === 1 ? "member" : "members"}, ${t.invoices} ${t.invoices === 1 ? "invoice" : "invoices"}`, lead: true },
            {
              label: "Overdue",
              value: <span className={t.overdueMinor ? "text-bad-text" : undefined}>{fig(t.overdueMinor)}</span>,
              hint: t.overdueMembers ? `${t.overdueMembers} ${t.overdueMembers === 1 ? "member" : "members"} past the due date` : "Nobody is past the due date",
            },
            { label: `Due in the next ${DUE_SOON_DAYS} days`, value: fig(t.dueSoonMinor), hint: "Part payments and new invoices coming due" },
          ]}
        />
      )}

      <section className="overflow-hidden rounded-[22px] border bg-card shadow-card">
        <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3.5 sm:px-5">
          <Segmented
            label="Show"
            items={DUES_VIEWS.map((v) => ({ key: v, label: DUES_VIEW_LABELS[v], count: d.counts[v], href: `${page}${qs({ view: v === "all" ? undefined : v, sort: keepSort, q: q || undefined })}` }))}
            active={view}
            className="min-w-0 shrink"
          />
          <form action={page} className="ml-auto flex flex-wrap items-center gap-2">
            {view !== "all" && <input type="hidden" name="view" value={view} />}
            <label className="relative">
              <span className="sr-only">Search pending payments</span>
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input name="q" defaultValue={q} placeholder="Name, phone or invoice" className="w-56 pl-9" />
            </label>
            <SortSelect value={sort} />
          </form>
        </div>
        {d.rows.length === 0 ? (
          <EmptyState
            icon={<HandCoins />}
            title={q ? "Nobody matches that search" : view === "overdue" ? "Nothing overdue" : view === "soon" ? "Nothing coming due" : "Nobody owes anything"}
            description={q || view !== "all" ? undefined : "Unpaid and part-paid invoices show up here until they're paid in full."}
          />
        ) : (
          <div className="overflow-x-auto">
            <DuesTable rows={d.rows} gymSlug={slug} base={base} gymName={ctx.gym.name} currency={currency} timeZone={ctx.gym.timezone} canRecord={canRecord} />
          </div>
        )}
        {d.rows.length > 0 && (
          <p className="border-t px-5 py-3 text-xs text-muted-foreground">
            Click a name to see every open invoice and what was paid. Collect takes the oldest invoice first.
          </p>
        )}
      </section>
    </>
  );
}
