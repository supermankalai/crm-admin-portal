import "server-only";
import { fromDateString } from "@/domain/dates";
import { inclusiveTotals } from "@/domain/money";
import { SHOP_ORDER_STATUSES, type ShopOrderStatus } from "@/domain/shop";
import type { CancelShopOrderInput, CollectShopOrderInput } from "@/lib/validation/shop";
import type { Prisma } from "@/generated/prisma/client";
import { recordAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { nextInvoiceNumber, payAtSale } from "../billing/shared";
import { todayFor } from "../members/shared";
import { notifyOrderCancelled, notifyOrderReady } from "./notify";
import { assertShop } from "./shared";
import { ORDER_SELECT, toOrderView, type OrderView } from "./views";

/** Gym shop orders for staff (web admin and staff app): list, ready, collect (invoice + payment), cancel. */

const PAGE_SIZE = 25;
export const STALE_ORDER = "This order was already updated. Refresh to see its status.";

function assertOrders(ctx: TenantContext) {
  assertShop(ctx);
  assertCan(ctx, "shop.orders");
}

function assertOrderWrite(ctx: TenantContext): string {
  assertOrders(ctx);
  assertWritable(ctx);
  if (!ctx.staffId) throw new ForbiddenError();
  return ctx.staffId;
}

export async function listOrders(ctx: TenantContext, opts: { status?: ShopOrderStatus; q?: string; page?: number }) {
  assertOrders(ctx);
  const q = opts.q?.trim();
  const search: Prisma.ShopOrderWhereInput = !q
    ? {}
    : /^#?\d{1,9}$/.test(q)
      ? { number: Number(q.replace("#", "")) }
      : { OR: q.split(/\s+/).slice(0, 3).map((word) => ({ member: { OR: [{ firstName: { contains: word, mode: "insensitive" as const } }, { lastName: { contains: word, mode: "insensitive" as const } }] } })) };
  return inTenant(ctx, async (tx) => {
    const [rows, grouped] = await Promise.all([
      tx.shopOrder.findMany({
        where: { ...search, ...(opts.status ? { status: opts.status } : {}) },
        orderBy: { placedAt: "desc" },
        skip: (Math.max(1, opts.page ?? 1) - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: ORDER_SELECT,
      }),
      tx.shopOrder.groupBy({ by: ["status"], where: search, _count: { _all: true } }),
    ]);
    const counts = Object.fromEntries(SHOP_ORDER_STATUSES.map((s) => [s, 0])) as Record<ShopOrderStatus, number>;
    for (const g of grouped) counts[g.status] = g._count._all;
    return { orders: rows.map(toOrderView), counts, pageSize: PAGE_SIZE };
  });
}

/** New orders waiting for the desk (sidebar badge). */
export async function placedCount(ctx: TenantContext): Promise<number> {
  assertOrders(ctx);
  return inTenant(ctx, (tx) => tx.shopOrder.count({ where: { status: "PLACED" } }));
}

/**
 * Move an order on only if it is still in the expected status. Zero rows means someone else got
 * there first (or the order isn't in this gym): concurrent taps can't both win.
 */
async function transition(tx: Tx, orderId: string, from: ShopOrderStatus[], data: Prisma.ShopOrderUncheckedUpdateManyInput) {
  const updated = await tx.shopOrder.updateMany({ where: { id: orderId, status: { in: from } }, data });
  if (updated.count) return;
  const exists = await tx.shopOrder.count({ where: { id: orderId } });
  if (!exists) throw new NotFoundError("Order not found.");
  throw new ConflictError(STALE_ORDER);
}

async function view(tx: Tx, orderId: string) {
  return toOrderView(await tx.shopOrder.findFirstOrThrow({ where: { id: orderId }, select: ORDER_SELECT }));
}

export async function markReady(ctx: TenantContext, orderId: string, meta: RequestMeta): Promise<OrderView> {
  const staffId = assertOrderWrite(ctx);
  return inTenant(ctx, async (tx) => {
    await transition(tx, orderId, ["PLACED"], { status: "READY", readyAt: new Date(), handledById: staffId });
    const order = await view(tx, orderId);
    await notifyOrderReady(tx, ctx.gym.id, order);
    await recordAudit(tx, ctx, { action: "shop_order.ready", entityType: "ShopOrder", entityId: orderId }, meta);
    return order;
  });
}

/** Handed over and paid: one transaction makes the order Collected, its invoice and the payment. */
export async function collectOrder(ctx: TenantContext, input: CollectShopOrderInput, meta: RequestMeta): Promise<OrderView> {
  const staffId = assertOrderWrite(ctx);
  return inTenant(ctx, async (tx) => {
    // Claim the order first: this row lock makes a second, concurrent collect wait and then miss.
    await transition(tx, input.orderId, ["READY"], { handledById: staffId });
    const order = await view(tx, input.orderId);
    const today = todayFor(ctx);
    const totals = inclusiveTotals(order.totalMinor, ctx.gym.taxRateBps);
    const invoice = await tx.invoice.create({
      data: {
        gymId: ctx.gym.id,
        number: await nextInvoiceNumber(tx, ctx),
        description: `Shop order #${order.number}`,
        memberId: order.member.id,
        currency: order.currency,
        ...totals,
        issuedAt: new Date(),
        dueDate: fromDateString(today),
      },
      select: { id: true },
    });
    await payAtSale(tx, ctx, staffId, { id: invoice.id, memberId: order.member.id, totalMinor: totals.totalMinor, dueDate: today }, { payNow: "full", amountMinor: null, method: input.method, reference: input.reference ?? null }, meta);
    await tx.shopOrder.update({ where: { id: order.id }, data: { status: "COLLECTED", collectedAt: new Date(), invoiceId: invoice.id }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "shop_order.collect", entityType: "ShopOrder", entityId: order.id, changes: { invoiceId: invoice.id, method: input.method } }, meta);
    return view(tx, order.id);
  });
}

export async function staffCancelOrder(ctx: TenantContext, input: CancelShopOrderInput, meta: RequestMeta): Promise<OrderView> {
  const staffId = assertOrderWrite(ctx);
  return inTenant(ctx, async (tx) => {
    await transition(tx, input.orderId, ["PLACED", "READY"], {
      status: "CANCELLED", cancelledAt: new Date(), cancelledBy: "STAFF", cancelReason: input.reason ?? null, handledById: staffId,
    });
    const order = await view(tx, input.orderId);
    await notifyOrderCancelled(tx, ctx.gym.id, order);
    await recordAudit(tx, ctx, { action: "shop_order.cancel", entityType: "ShopOrder", entityId: order.id, changes: { by: "STAFF", reason: order.cancelReason } }, meta);
    return order;
  });
}
