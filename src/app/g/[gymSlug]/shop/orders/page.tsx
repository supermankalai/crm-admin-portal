import type { Metadata } from "next";
import { ShoppingBag } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { LinkTabs } from "@/components/link-tabs";
import { Pagination } from "@/components/pagination";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDateTime } from "@/domain/dates";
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
const STATUS_BADGE: Record<ShopOrderStatus, "info" | "warning" | "success" | "secondary"> = { PLACED: "info", READY: "warning", COLLECTED: "success", CANCELLED: "secondary" };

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
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <LinkTabs
          label="Order status"
          active={view}
          tabs={[
            ...SHOP_ORDER_STATUSES.map((s) => ({ key: s, label: TAB_LABELS[s], href: href(s), count: result.counts[s] })),
            { key: "ALL", label: "All", href: href("ALL") },
          ]}
        />
        <form action={base} className="flex gap-2">
          <Input name="q" defaultValue={q} placeholder="Order # or member name" aria-label="Search orders" className="w-56" />
          {view !== "PLACED" && <input type="hidden" name="status" value={view} />}
        </form>
      </div>
      {result.orders.length === 0 ? (
        <Card className="mt-4">
          <EmptyState icon={<ShoppingBag />} title={q ? "No orders match" : "No orders here"} description={q ? "Try an order number or another name." : "New orders from the member app show up here."} />
        </Card>
      ) : (
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {result.orders.map((o) => (
            <Card key={o.id} role="article" aria-label={`Order #${o.number}`} className="gap-3 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">
                    #{o.number} · {o.member.name}
                  </p>
                  <p className="text-xs text-muted-foreground">Placed {formatDateTime(o.placedAt, ctx.gym.timezone)}</p>
                </div>
                <Badge variant={STATUS_BADGE[o.status]}>{SHOP_STATUS_LABELS[o.status]}</Badge>
              </div>
              <ul className="grid gap-1 text-sm">
                {o.items.map((it, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span>
                      {it.quantity} × {it.name}
                      {it.option && <span className="text-muted-foreground"> · {it.option}</span>}
                    </span>
                    <span className="tabular-nums">{formatMoney(it.lineTotalMinor, o.currency)}</span>
                  </li>
                ))}
              </ul>
              {o.note && <p className="rounded-md bg-muted px-3 py-2 text-sm">{o.note}</p>}
              {o.status === "CANCELLED" && (
                <p className="text-xs text-muted-foreground">
                  Cancelled by {o.cancelledBy === "MEMBER" ? "the member" : "the gym"}
                  {o.cancelReason ? `: ${o.cancelReason}` : ""}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                <span className="font-semibold tabular-nums">Total {formatMoney(o.totalMinor, o.currency)}</span>
                {canWrite && (o.status === "PLACED" || o.status === "READY") && <OrderActions gymSlug={ctx.gym.slug} orderId={o.id} number={o.number} status={o.status} total={formatMoney(o.totalMinor, o.currency)} />}
              </div>
            </Card>
          ))}
        </div>
      )}
      <div className="mt-4">
        <Pagination page={page} pageCount={Math.max(1, Math.ceil(total / result.pageSize))} total={total} noun="orders" basePath={base} params={{ status: view, q: q || undefined }} />
      </div>
    </>
  );
}
