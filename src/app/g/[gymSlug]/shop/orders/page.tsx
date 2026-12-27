import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { ShoppingBag } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/pagination";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { formatDateTime } from "@/domain/dates";
import type { RowTone } from "@/domain/member-list";
import { formatMoney } from "@/domain/money";
import { SHOP_ORDER_STATUSES, SHOP_STATUS_LABELS, type ShopOrderStatus } from "@/domain/shop";
import { gymBase } from "@/lib/gym-url";
import { listOrders, placedCount } from "@/server/services/shop/orders";
import { shopAvailable } from "@/server/services/shop/shared";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { ShopNotInPlan, ShopTabs } from "../shop-tabs";
import { OrderActions } from "./order-actions";

export const metadata: Metadata = { title: "Shop orders" };

const TAB_LABELS: Record<ShopOrderStatus, string> = { PLACED: "Placed", READY: "Ready", COLLECTED: "Collected", CANCELLED: "Cancelled" };
const STATUS_TONE: Record<ShopOrderStatus, RowTone> = { PLACED: "info", READY: "warn", COLLECTED: "good", CANCELLED: "neutral" };

export default async function ShopOrdersPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "shop.orders")) return <AccessDenied what="the shop" />;
  if (!shopAvailable(ctx)) return <ShopNotInPlan slug={ctx.gym.slug} canManageBilling={hasPermission(ctx, "billing.manage")} />;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 60) : "";
  const raw = typeof sp.status === "string" ? sp.status : "";
  // Searching looks across every status; otherwise the desk starts on new orders.
  const view: ShopOrderStatus | "ALL" = (SHOP_ORDER_STATUSES as readonly string[]).includes(raw) ? (raw as ShopOrderStatus) : raw === "ALL" || q ? "ALL" : "PLACED";
  const page = Math.max(1, Number(sp.page) || 1);
  const [result, placed] = await Promise.all([
    listOrders(ctx, { status: view === "ALL" ? undefined : view, q, page }),
    placedCount(ctx),
  ]);
  const canWrite = ctx.access.writable && !ctx.supportSessionId;
  const base = `${gymBase(ctx.gym.slug)}/shop/orders`;
  const href = (status: string) => `${base}?${new URLSearchParams({ status, ...(q ? { q } : {}) })}`;
  const total = view === "ALL" ? Object.values(result.counts).reduce((a, b) => a + b, 0) : result.counts[view];

  return (
    <>
      <PageHeader title="Shop" description="Members order in the app and collect at the front desk. Mark orders ready, then collected when they pay." />
      <ShopTabs slug={ctx.gym.slug} active="orders" placed={placed} />
      <div className="mt-5 mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Order status"
          active={view}
          items={[...SHOP_ORDER_STATUSES.map((s) => ({ key: s, label: TAB_LABELS[s], href: href(s), count: result.counts[s] })), { key: "ALL", label: "All", href: href("ALL") }]}
          className="min-w-0"
        />
        <form action={base} className="flex gap-2">
          <Input name="q" defaultValue={q} placeholder="Order number or member name" aria-label="Search orders" className="w-60 rounded-full" />
          {view !== "PLACED" && <input type="hidden" name="status" value={view} />}
        </form>
      </div>
      {result.orders.length === 0 ? (
        <Panel>
          <EmptyState icon={<ShoppingBag />} title={q ? "No orders match" : "No orders here"} description={q ? "Try an order number or another name." : "New orders from the member app show up here."} />
        </Panel>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          {result.orders.map((o, i) => (
            <article
              key={o.id}
              aria-label={`Order #${o.number}`}
              className="grid animate-rise-in gap-4 rounded-[22px] border bg-card p-5 shadow-card sm:p-6"
              style={{ "--i": Math.min(i, 8) } as CSSProperties}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="grid min-w-0 gap-0.5">
                  <p className="truncate text-[15px] font-semibold">
                    <span className="text-muted-foreground tabular-nums">#{o.number}</span> {o.member.name}
                  </p>
                  <p className="text-xs text-muted-foreground">Placed {formatDateTime(o.placedAt, ctx.gym.timezone)}</p>
                </div>
                <StatusDot tone={STATUS_TONE[o.status]} className="mt-1">
                  {SHOP_STATUS_LABELS[o.status]}
                </StatusDot>
              </div>
              <ul className="-my-2 divide-y text-sm">
                {o.items.map((it, j) => (
                  <li key={j} className="flex justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="text-muted-foreground tabular-nums">{it.quantity} ×</span> {it.name}
                      {it.option && <span className="text-muted-foreground">, {it.option}</span>}
                    </span>
                    <span className="tabular-nums">{formatMoney(it.lineTotalMinor, o.currency)}</span>
                  </li>
                ))}
              </ul>
              {o.note && <p className="rounded-[14px] bg-foreground/[0.035] px-3.5 py-2.5 text-sm">{o.note}</p>}
              {o.status === "CANCELLED" && (
                <p className="text-xs text-muted-foreground">
                  Cancelled by {o.cancelledBy === "MEMBER" ? "the member" : "the gym"}
                  {o.cancelReason ? `: ${o.cancelReason}` : ""}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
                <span className="font-semibold tabular-nums">Total {formatMoney(o.totalMinor, o.currency)}</span>
                {canWrite && (o.status === "PLACED" || o.status === "READY") && <OrderActions gymSlug={ctx.gym.slug} orderId={o.id} number={o.number} status={o.status} total={formatMoney(o.totalMinor, o.currency)} />}
              </div>
            </article>
          ))}
        </div>
      )}
      <div className="mt-4">
        <Pagination page={page} pageCount={Math.max(1, Math.ceil(total / result.pageSize))} total={total} noun="orders" basePath={base} params={{ status: view, q: q || undefined }} />
      </div>
    </>
  );
}
