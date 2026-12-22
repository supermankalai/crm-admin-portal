import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { can } from "@/domain/permissions";
import { createTwoGyms, type World } from "../support/fixtures";
import { asApp, disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Gym shop tables: tenant isolation, members see visible products and only their own orders. */

let w: World;
const ids = { visible: createId(), hidden: createId(), archived: createId(), orderA1: createId(), orderA2: createId(), a2: createId() };
const users = { alice: createId(), anil: createId() };

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const g = w.gymA.id;
  const product = (id: string, over: object = {}) => ({ id, gymId: g, name: `P ${id.slice(0, 4)}`, category: "SUPPLEMENTS" as const, priceMinor: 1000, currency: "INR", ...over });
  await db.shopProduct.createMany({
    data: [product(ids.visible), product(ids.hidden, { isVisible: false }), product(ids.archived, { deletedAt: new Date() })],
  });
  await db.member.create({ data: { id: ids.a2, gymId: g, memberNumber: 2, firstName: "Anil", lastName: "Arora", checkInCode: "AAAA222222" } });
  await db.user.createMany({
    data: [
      { id: users.alice, email: "alice.app@test.example", name: "Alice", passwordHash: "$argon2id$placeholder" },
      { id: users.anil, email: "anil.app@test.example", name: "Anil", passwordHash: "$argon2id$placeholder" },
    ],
  });
  await db.memberAccount.createMany({
    data: [
      { gymId: g, memberId: w.memberA.id, userId: users.alice },
      { gymId: g, memberId: ids.a2, userId: users.anil },
    ],
  });
  for (const [orderId, memberId, number] of [[ids.orderA1, w.memberA.id, 1001], [ids.orderA2, ids.a2, 1002]] as const) {
    await db.shopOrder.create({ data: { id: orderId, gymId: g, number, memberId, totalMinor: 1000, currency: "INR" } });
    await db.shopOrderItem.create({ data: { gymId: g, orderId, productId: ids.visible, name: "P", unitPriceMinor: 1000, quantity: 1, lineTotalMinor: 1000 } });
  }
});

afterAll(disconnectAll);

const asAlice = (memberAction = false) => ({ userId: users.alice, gymId: w.gymA.id, memberId: w.memberA.id, memberAction });

describe("tenant isolation", () => {
  it("gym B's owner can't read gym A's products or orders", async () => {
    const asB = { userId: w.users.ownerB.id, gymId: w.gymB.id };
    expect(await asApp(asB, (tx) => tx.shopProduct.count())).toBe(0);
    expect(await asApp(asB, (tx) => tx.shopOrder.count())).toBe(0);
    expect(await asApp(asB, (tx) => tx.shopOrderItem.count())).toBe(0);
  });

  it("gym A's desk reads all of gym A's products and orders", async () => {
    const asDesk = { userId: w.users.deskA.id, gymId: w.gymA.id };
    expect(await asApp(asDesk, (tx) => tx.shopProduct.count())).toBe(3);
    expect(await asApp(asDesk, (tx) => tx.shopOrder.count())).toBe(2);
  });
});

describe("member context", () => {
  it("reads visible products only", async () => {
    const rows = await asApp(asAlice(), (tx) => tx.shopProduct.findMany({ select: { id: true } }));
    expect(rows.map((r) => r.id)).toEqual([ids.visible]);
  });

  it("reads only their own orders and lines", async () => {
    const orders = await asApp(asAlice(), (tx) => tx.shopOrder.findMany({ select: { id: true } }));
    expect(orders.map((o) => o.id)).toEqual([ids.orderA1]);
    expect(await asApp(asAlice(), (tx) => tx.shopOrderItem.count({ where: { orderId: ids.orderA2 } }))).toBe(0);
    expect(await asApp(asAlice(), (tx) => tx.shopOrderItem.count({ where: { orderId: ids.orderA1 } }))).toBe(1);
  });

  it("can't insert an order outside the member-action path", async () => {
    await expect(
      asApp(asAlice(), (tx) => tx.shopOrder.createMany({ data: [{ gymId: w.gymA.id, number: 1500, memberId: w.memberA.id, totalMinor: 1, currency: "INR" }] })),
    ).rejects.toThrow();
  });

  it("can't insert an order for another member even as a member action", async () => {
    await expect(
      asApp(asAlice(true), (tx) => tx.shopOrder.createMany({ data: [{ gymId: w.gymA.id, number: 1501, memberId: ids.a2, totalMinor: 1, currency: "INR" }] })),
    ).rejects.toThrow();
  });

  it("gets numbers from the counter during a member action", async () => {
    const n = await asApp(asAlice(true), (tx) => tx.$queryRaw<{ n: number }[]>`SELECT shop_next_order_number() AS n`);
    expect(n[0].n).toBe(1001);
    await expect(asApp(asAlice(false), (tx) => tx.$queryRaw`SELECT shop_next_order_number()`)).rejects.toThrow();
  });

  it("may cancel their placed order but not mark it ready or touch another's", async () => {
    await expect(
      asApp(asAlice(true), (tx) => tx.shopOrder.updateMany({ where: { id: ids.orderA1 }, data: { status: "READY", readyAt: new Date() } })),
    ).rejects.toThrow();
    const other = await asApp(asAlice(true), (tx) =>
      tx.shopOrder.updateMany({ where: { id: ids.orderA2 }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledBy: "MEMBER" } }),
    );
    expect(other.count).toBe(0);
    const own = await asApp(asAlice(true), (tx) =>
      tx.shopOrder.updateMany({ where: { id: ids.orderA1 }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledBy: "MEMBER" } }),
    );
    expect(own.count).toBe(1);
  });
});

describe("permissions", () => {
  it("front desk handles orders, only owners and managers manage products", () => {
    expect(can("FRONT_DESK", "shop.orders")).toBe(true);
    expect(can("FRONT_DESK", "shop.manage")).toBe(false);
    expect(can("TRAINER", "shop.orders")).toBe(false);
    expect(can("MANAGER", "shop.manage")).toBe(true);
    expect(can("OWNER", "shop.manage")).toBe(true);
  });
});
