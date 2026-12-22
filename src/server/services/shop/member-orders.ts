import "server-only";
import { lineProblem, orderTotal, SHOP_LIMITS, SHOP_LINE_PROBLEM_TEXT, type ShopLineProblem } from "@/domain/shop";
import type { PlaceShopOrderInput, ShopCartLine } from "@/lib/validation/shop";
import { recordMemberAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { FeatureNotInPlanError, NotFoundError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { inMember, inMemberAction, type MemberContext } from "@/server/tenant/member";
import { assertMemberWritable } from "../fitness/common";
import { PRODUCT_SELECT, toProductView, type ProductView } from "./products";
import { ORDER_SELECT, toOrderView, type OrderView } from "./views";

/** Gym shop for members (member app): catalog, cart check, place, follow and cancel orders. */

const PAGE_SIZE = 20;

export type MemberProductView = Omit<ProductView, "isVisible" | "archived" | "sortOrder">;
export type CheckedLine = ShopCartLine & { name: string | null; unitPriceMinor: number | null; problem: ShopLineProblem | null };

export function memberShopEnabled(ctx: MemberContext): boolean {
  return Boolean(ctx.plan?.features.shop);
}

/** Show the shop in the member app: in the plan and at least one product on show. */
export async function memberShopVisible(ctx: MemberContext): Promise<boolean> {
  if (!memberShopEnabled(ctx)) return false;
  return (await inMember(ctx, (tx) => tx.shopProduct.count({ where: { deletedAt: null, isVisible: true }, take: 1 }))) > 0;
}

function assertMemberShop(ctx: MemberContext) {
  if (!memberShopEnabled(ctx)) throw new FeatureNotInPlanError("The gym shop isn't available at this gym.");
}

export async function memberShopCatalog(ctx: MemberContext): Promise<{ products: MemberProductView[] }> {
  assertMemberShop(ctx);
  const rows = await inMember(ctx, (tx) =>
    tx.shopProduct.findMany({ where: { deletedAt: null, isVisible: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: PRODUCT_SELECT }),
  );
  return {
    products: rows.map((r) => {
      const { isVisible: _v, archived: _a, sortOrder: _s, ...view } = toProductView(r);
      return view;
    }),
  };
}

/** Members only see visible, non-archived products of their gym (RLS), so anything else is "gone". */
async function checkLines(tx: Tx, lines: ShopCartLine[]) {
  const ids = [...new Set(lines.map((l) => l.productId))];
  const products = await tx.shopProduct.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, priceMinor: true, options: true, inStock: true, isVisible: true, deletedAt: true },
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  const checked: CheckedLine[] = lines.map((l) => {
    const p = byId.get(l.productId) ?? null;
    const problem = lineProblem(p && { ...p, options: p.options ?? [] }, l.option);
    return { productId: l.productId, option: l.option, quantity: l.quantity, name: p?.name ?? null, unitPriceMinor: p?.priceMinor ?? null, problem };
  });
  const totalMinor = orderTotal(checked.filter((l) => !l.problem).map((l) => ({ unitPriceMinor: l.unitPriceMinor!, quantity: l.quantity })));
  return { lines: checked, totalMinor };
}

/** Prices and availability from the server, for the cart screen. The app's numbers are only a preview. */
export async function checkCart(ctx: MemberContext, lines: ShopCartLine[]) {
  assertMemberShop(ctx);
  return inMember(ctx, (tx) => checkLines(tx, lines));
}

export async function placeOrder(ctx: MemberContext, input: PlaceShopOrderInput, meta: RequestMeta): Promise<OrderView> {
  assertMemberShop(ctx);
  assertMemberWritable(ctx);
  return inMemberAction(ctx, async (tx) => {
    const open = await tx.shopOrder.count({ where: { memberId: ctx.memberId, status: { in: ["PLACED", "READY"] } } });
    if (open >= SHOP_LIMITS.maxOpenOrders) {
      throw new ValidationError(`You already have ${SHOP_LIMITS.maxOpenOrders} orders waiting. Collect or cancel one first.`);
    }
    const { lines, totalMinor } = await checkLines(tx, input.lines);
    const problems = lines.filter((l) => l.problem);
    if (problems.length) {
      throw new ValidationError("Some items in your cart can't be ordered.", {
        lines: problems.map((l) => `${l.name ?? "An item"}: ${SHOP_LINE_PROBLEM_TEXT[l.problem!]}`),
      });
    }
    const [{ n }] = await tx.$queryRaw<{ n: number }[]>`SELECT shop_next_order_number() AS n`;
    const order = await tx.shopOrder.create({
      data: {
        gymId: ctx.gym.id,
        number: n,
        memberId: ctx.memberId,
        note: input.note ?? null,
        totalMinor,
        currency: ctx.gym.currency,
        items: {
          create: lines.map((l, position) => ({
            position, productId: l.productId, name: l.name!, option: l.option, unitPriceMinor: l.unitPriceMinor!, quantity: l.quantity, lineTotalMinor: l.unitPriceMinor! * l.quantity,
          })),
        },
      },
      select: ORDER_SELECT,
    });
    await recordMemberAudit(tx, ctx, { action: "shop_order.place", entityType: "ShopOrder", entityId: order.id, changes: { number: n, totalMinor, lines: lines.length } }, meta);
    return toOrderView(order);
  });
}

export async function memberOrders(ctx: MemberContext, page = 1): Promise<OrderView[]> {
  assertMemberShop(ctx);
  const rows = await inMember(ctx, (tx) =>
    tx.shopOrder.findMany({ where: { memberId: ctx.memberId }, orderBy: { placedAt: "desc" }, skip: (Math.max(1, page) - 1) * PAGE_SIZE, take: PAGE_SIZE, select: ORDER_SELECT }),
  );
  return rows.map(toOrderView);
}

export async function memberOrder(ctx: MemberContext, orderId: string): Promise<OrderView> {
  assertMemberShop(ctx);
  const row = await inMember(ctx, (tx) => tx.shopOrder.findFirst({ where: { id: orderId, memberId: ctx.memberId }, select: ORDER_SELECT }));
  if (!row) throw new NotFoundError("Order not found.");
  return toOrderView(row);
}

/** A member may cancel while the order is still Placed. */
export async function memberCancelOrder(ctx: MemberContext, orderId: string, meta: RequestMeta): Promise<OrderView> {
  assertMemberShop(ctx);
  return inMemberAction(ctx, async (tx) => {
    const updated = await tx.shopOrder.updateMany({
      where: { id: orderId, memberId: ctx.memberId, status: "PLACED" },
      data: { status: "CANCELLED", cancelledAt: new Date(), cancelledBy: "MEMBER" },
    });
    if (!updated.count) {
      const exists = await tx.shopOrder.findFirst({ where: { id: orderId, memberId: ctx.memberId }, select: { status: true } });
      if (!exists) throw new NotFoundError("Order not found.");
      throw new ValidationError(exists.status === "READY" ? "Your order is already packed. Please talk to the front desk." : "This order can't be cancelled any more.");
    }
    await recordMemberAudit(tx, ctx, { action: "shop_order.cancel", entityType: "ShopOrder", entityId: orderId, changes: { by: "MEMBER" } }, meta);
    return toOrderView(await tx.shopOrder.findFirstOrThrow({ where: { id: orderId }, select: ORDER_SELECT }));
  });
}
