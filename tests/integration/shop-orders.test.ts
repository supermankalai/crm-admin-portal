import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appDb } from "@/server/db/client";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { checkCart, memberCancelOrder, memberOrder, memberOrders, memberShopCatalog, placeOrder } from "@/server/services/shop/member-orders";
import { collectOrder, listOrders, markReady, placedCount, staffCancelOrder } from "@/server/services/shop/orders";
import { archiveProduct, saveProduct, setProductFlags } from "@/server/services/shop/products";
import { resolveMemberContext, type MemberContext } from "@/server/tenant/member";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Gym shop orders: members place and cancel, staff mark ready, collect (invoice + payment) and cancel. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const product = (name: string, over: object = {}) => ({ name, description: null, category: "SUPPLEMENTS" as const, priceMinor: 500, options: [] as string[], inStock: true, isVisible: true, ...over });

let w: World;
let ownerA: TenantContext;
let deskA: TenantContext;
let trainerA: TenantContext;
let ownerB: TenantContext;
let alice: MemberContext;
let bob: MemberContext;
const p = { bar: "", tee: "", hidden: "", gone: "", out: "", gymB: "" };

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const plan = await db.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", currency: "INR", taxRateBps: 1800 } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
    await db.gymCounter.create({ data: { gymId: g.id, key: "invoice", value: 0 } });
  }
  const trainerUser = await db.user.create({ data: { email: "tara@shop.test", name: "Tara", passwordHash: "$argon2id$x" } });
  await db.staffMember.create({ data: { gymId: w.gymA.id, userId: trainerUser.id, role: "TRAINER" } });
  const aliceUser = await db.user.create({ data: { email: "alice@shop.test", name: "Alice", passwordHash: "$argon2id$x" } });
  const bobUser = await db.user.create({ data: { email: "bob@shop.test", name: "Bob", passwordHash: "$argon2id$x" } });
  await db.memberAccount.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: aliceUser.id } });
  await db.memberAccount.create({ data: { gymId: w.gymB.id, memberId: w.memberB.id, userId: bobUser.id } });

  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  trainerA = (await resolveTenant(u(trainerUser), "gym-a"))!;
  ownerB = (await resolveTenant(u(w.users.ownerB), "gym-b"))!;
  alice = (await resolveMemberContext(u(aliceUser), { slug: "gym-a" }))!;
  bob = (await resolveMemberContext(u(bobUser), { slug: "gym-b" }))!;

  p.bar = (await saveProduct(ownerA, product("Protein bar"), meta)).id;
  p.tee = (await saveProduct(ownerA, product("T-shirt", { category: "APPAREL", priceMinor: 600, options: ["S", "M"] }), meta)).id;
  p.hidden = (await saveProduct(ownerA, product("Hidden", { isVisible: false }), meta)).id;
  p.gone = (await saveProduct(ownerA, product("Gone"), meta)).id;
  await archiveProduct(ownerA, p.gone, meta);
  p.out = (await saveProduct(ownerA, product("Shaker", { inStock: false }), meta)).id;
  p.gymB = (await saveProduct(ownerB, product("B bar"), meta)).id;
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

const line = (productId: string, quantity = 1, option: string | null = null) => ({ productId, option, quantity });
const db = () => getOwnerDb();
async function cancelAllOpen() {
  await db().shopOrder.updateMany({ where: { status: { in: ["PLACED", "READY"] } }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledBy: "STAFF" } });
}

describe("the member's catalog", () => {
  it("lists visible products, out of stock included", async () => {
    const { products } = await memberShopCatalog(alice);
    expect(products.map((x) => x.name).sort()).toEqual(["Protein bar", "Shaker", "T-shirt"]);
    expect(products.find((x) => x.name === "Shaker")?.inStock).toBe(false);
  });
});

describe("placing an order", () => {
  it("server prices win, and the order keeps its own copy", async () => {
    const order = await placeOrder(alice, { lines: [{ ...line(p.bar, 2), unitPriceMinor: 1 } as never, line(p.tee, 1, "M")], note: "After 6 pm" }, meta);
    expect(order.number).toBe(1001);
    expect(order.status).toBe("PLACED");
    expect(order.totalMinor).toBe(500 * 2 + 600);
    expect(order.items).toEqual([
      { name: "Protein bar", option: null, unitPriceMinor: 500, quantity: 2, lineTotalMinor: 1000 },
      { name: "T-shirt", option: "M", unitPriceMinor: 600, quantity: 1, lineTotalMinor: 600 },
    ]);
    await saveProduct(ownerA, { ...product("Protein bar", { priceMinor: 900 }), id: p.bar }, meta);
    expect((await memberOrder(alice, order.id)).totalMinor).toBe(1600);
    await saveProduct(ownerA, { ...product("Protein bar"), id: p.bar }, meta);
  });

  it("rejects unavailable lines with reasons and creates nothing", async () => {
    const before = await db().shopOrder.count();
    const lines = [line(p.hidden), line(p.gone), line(p.out), line(p.tee, 1, "XL"), line(p.tee), line(p.gymB), line(p.bar)];
    const checked = await checkCart(alice, lines);
    expect(checked.lines.map((l) => l.problem)).toEqual(["gone", "gone", "out_of_stock", "option_invalid", "option_needed", "gone", null]);
    expect(checked.totalMinor).toBe(500);
    await expect(placeOrder(alice, { lines, note: null }, meta)).rejects.toBeInstanceOf(ValidationError);
    expect(await db().shopOrder.count()).toBe(before);
  });

  it("allows a member without an active membership (account still active)", async () => {
    expect(await db().membership.count({ where: { memberId: w.memberA.id, status: "ACTIVE" } })).toBe(0);
    const order = await placeOrder(alice, { lines: [line(p.bar)], note: null }, meta);
    expect(order.number).toBe(1002);
  });

  it("refuses a 6th open order", async () => {
    await cancelAllOpen();
    for (let i = 0; i < 5; i++) await placeOrder(alice, { lines: [line(p.bar)], note: null }, meta);
    await expect(placeOrder(alice, { lines: [line(p.bar)], note: null }, meta)).rejects.toBeInstanceOf(ValidationError);
    await cancelAllOpen();
  });

  it("numbers orders per gym", async () => {
    expect((await placeOrder(bob, { lines: [line(p.gymB)], note: null }, meta)).number).toBe(1001);
  });
});

describe("member views and cancel", () => {
  it("lists own orders and hides other members' orders", async () => {
    const mine = await memberOrders(alice, 1);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((o) => o.member.id === w.memberA.id)).toBe(true);
    await expect(memberOrder(bob, mine[0].id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("cancels a placed order but not a ready one", async () => {
    const a = await placeOrder(alice, { lines: [line(p.bar)], note: null }, meta);
    const cancelled = await memberCancelOrder(alice, a.id, meta);
    expect(cancelled).toMatchObject({ status: "CANCELLED", cancelledBy: "MEMBER" });
    const b = await placeOrder(alice, { lines: [line(p.bar)], note: null }, meta);
    await markReady(deskA, b.id, meta);
    await expect(memberCancelOrder(alice, b.id, meta)).rejects.toBeInstanceOf(ValidationError);
    await cancelAllOpen();
  });
});

describe("staff handling", () => {
  it("marks ready and tells the member", async () => {
    const order = await placeOrder(alice, { lines: [line(p.bar)], note: null }, meta);
    expect(await placedCount(deskA)).toBe(1);
    const ready = await markReady(deskA, order.id, meta);
    expect(ready.status).toBe("READY");
    const note = await db().notification.findFirst({ where: { type: "SHOP_ORDER_READY", entityId: order.id } });
    expect(note).toMatchObject({ title: `Order #${order.number} is ready`, body: "Collect it at the front desk." });
    await expect(markReady(deskA, order.id, meta)).rejects.toBeInstanceOf(ConflictError);
    await cancelAllOpen();
  });

  it("collects with a tax-inclusive invoice and one payment", async () => {
    const order = await placeOrder(alice, { lines: [line(p.bar, 2)], note: null }, meta);
    await markReady(deskA, order.id, meta);
    const done = await collectOrder(deskA, { orderId: order.id, method: "CASH", reference: null }, meta);
    expect(done.status).toBe("COLLECTED");
    expect(done.invoiceId).toBeTruthy();
    const invoice = await db().invoice.findUniqueOrThrow({ where: { id: done.invoiceId! }, include: { payments: true } });
    expect(invoice).toMatchObject({ subtotalMinor: 847, taxMinor: 153, totalMinor: 1000, amountPaidMinor: 1000, status: "PAID", description: `Shop order #${order.number}`, memberId: w.memberA.id });
    expect(invoice.payments).toHaveLength(1);
    expect(invoice.payments[0]).toMatchObject({ status: "COMPLETED", method: "CASH", amountMinor: 1000 });
  });

  it("concurrent collect creates one invoice", async () => {
    const order = await placeOrder(alice, { lines: [line(p.bar)], note: null }, meta);
    await markReady(ownerA, order.id, meta);
    const invoicesBefore = await db().invoice.count();
    const results = await Promise.allSettled([
      collectOrder(deskA, { orderId: order.id, method: "TRANSFER", reference: "UPI123" }, meta),
      collectOrder(ownerA, { orderId: order.id, method: "CASH", reference: null }, meta),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(ConflictError);
    expect(await db().invoice.count()).toBe(invoicesBefore + 1);
  });

  it("can't collect an order that isn't ready", async () => {
    const order = await placeOrder(alice, { lines: [line(p.bar)], note: null }, meta);
    await expect(collectOrder(deskA, { orderId: order.id, method: "CASH", reference: null }, meta)).rejects.toBeInstanceOf(ConflictError);
    await cancelAllOpen();
  });

  it("cancels a ready order with a reason the member sees", async () => {
    const order = await placeOrder(alice, { lines: [line(p.bar)], note: null }, meta);
    await markReady(deskA, order.id, meta);
    const cancelled = await staffCancelOrder(deskA, { orderId: order.id, reason: "Sold out, sorry." }, meta);
    expect(cancelled).toMatchObject({ status: "CANCELLED", cancelledBy: "STAFF", cancelReason: "Sold out, sorry." });
    const note = await db().notification.findFirst({ where: { type: "SHOP_ORDER_CANCELLED", entityId: order.id } });
    expect(note).toMatchObject({ title: `Order #${order.number} was cancelled`, body: "Sold out, sorry." });
  });

  it("lists orders with counts and search", async () => {
    const { orders, counts } = await listOrders(deskA, { status: "COLLECTED", page: 1 });
    expect(orders.every((o) => o.status === "COLLECTED")).toBe(true);
    expect(counts.COLLECTED).toBe(2);
    expect(orders[0].member.name).toBe("Alice Anand");
    const found = await listOrders(deskA, { q: "Alice", page: 1 });
    expect(found.orders.length).toBeGreaterThan(0);
    const byNumber = await listOrders(deskA, { q: String(orders[0].number), page: 1 });
    expect(byNumber.orders.map((o) => o.id)).toEqual([orders[0].id]);
  });

  it("refuses trainers and other gyms", async () => {
    const order = await placeOrder(alice, { lines: [line(p.bar)], note: null }, meta);
    await expect(markReady(trainerA, order.id, meta)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listOrders(trainerA, { page: 1 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(markReady(ownerB, order.id, meta)).rejects.toBeInstanceOf(NotFoundError);
    await cancelAllOpen();
  });

  it("other gyms' products don't leak into gym A's catalog", async () => {
    await setProductFlags(ownerB, { productId: p.gymB, isVisible: true }, meta);
    expect((await memberShopCatalog(alice)).products.map((x) => x.id)).not.toContain(p.gymB);
  });
});
