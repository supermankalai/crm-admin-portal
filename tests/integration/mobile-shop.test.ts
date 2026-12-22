import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as loginRoute from "@/app/api/mobile/v1/auth/login/route";
import * as selectGymRoute from "@/app/api/mobile/v1/auth/select-gym/route";
import * as filesRoute from "@/app/api/mobile/v1/files/[fileId]/route";
import * as gymRoute from "@/app/api/mobile/v1/gym/route";
import * as cartCheckRoute from "@/app/api/mobile/v1/member/shop/cart/check/route";
import * as memberCancelRoute from "@/app/api/mobile/v1/member/shop/orders/[orderId]/cancel/route";
import * as memberOrderRoute from "@/app/api/mobile/v1/member/shop/orders/[orderId]/route";
import * as memberOrdersRoute from "@/app/api/mobile/v1/member/shop/orders/route";
import * as catalogRoute from "@/app/api/mobile/v1/member/shop/products/route";
import * as staffCancelRoute from "@/app/api/mobile/v1/staff/shop/orders/[orderId]/cancel/route";
import * as staffCollectRoute from "@/app/api/mobile/v1/staff/shop/orders/[orderId]/collect/route";
import * as staffReadyRoute from "@/app/api/mobile/v1/staff/shop/orders/[orderId]/ready/route";
import * as staffOrdersRoute from "@/app/api/mobile/v1/staff/shop/orders/route";
import * as staffPhotoRoute from "@/app/api/mobile/v1/staff/shop/products/[productId]/photo/route";
import * as staffProductRoute from "@/app/api/mobile/v1/staff/shop/products/[productId]/route";
import * as staffProductsRoute from "@/app/api/mobile/v1/staff/shop/products/route";
import { hashPassword } from "@/server/auth/password";
import { appDb } from "@/server/db/client";
import { createTwoGyms, type World } from "../support/fixtures";
import { callApi, device } from "../support/mobile-api";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Gym shop over the mobile API: members order and follow, staff run the desk and the products. */

const PASSWORD = "Shop-Pass-2026";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
let w: World;
const tokens: Record<string, string> = {};
let productId = "";
let orderId = "";

async function token(email: string, slug = "gym-a") {
  const login = await callApi<{ accessToken: string }>(loginRoute.POST, { body: { identifier: email, password: PASSWORD, device: device() } });
  const scoped = await callApi<{ accessToken: string }>(selectGymRoute.POST, { token: login.body.accessToken, body: { gymSlug: slug } });
  if (scoped.status !== 200) throw new Error(`select-gym ${scoped.status} ${JSON.stringify(scoped.body)}`);
  return scoped.body.accessToken;
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const plan = await db.platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100 } });
  for (const g of [w.gymA, w.gymB]) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", currency: "INR" } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
    await db.gymCounter.create({ data: { gymId: g.id, key: "invoice", value: 0 } });
  }
  const hash = await hashPassword(PASSWORD);
  await db.user.updateMany({ data: { passwordHash: hash } });
  const trainer = await db.user.create({ data: { email: "trainer@shop.test", name: "Trainer", passwordHash: hash } });
  await db.staffMember.create({ data: { gymId: w.gymA.id, userId: trainer.id, role: "TRAINER" } });
  const a2 = await db.member.create({ data: { gymId: w.gymA.id, memberNumber: 2, firstName: "Anil", lastName: "Arora", checkInCode: "AAAA333333" } });
  for (const [email, gymId, memberId] of [["alice@shop.test", w.gymA.id, w.memberA.id], ["anil@shop.test", w.gymA.id, a2.id]] as const) {
    const u = await db.user.create({ data: { email, name: email, passwordHash: hash } });
    await db.memberAccount.create({ data: { gymId, memberId, userId: u.id } });
  }
  tokens.owner = await token(w.users.ownerA.email);
  tokens.desk = await token(w.users.deskA.email);
  tokens.trainer = await token("trainer@shop.test");
  tokens.alice = await token("alice@shop.test");
  tokens.anil = await token("anil@shop.test");
  tokens.ownerB = await token(w.users.ownerB.email, "gym-b");
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("shop over the mobile API", () => {
  it("hides the shop from members until a product is visible", async () => {
    const gym = await callApi<{ shop?: boolean; shopOrders?: boolean }>(gymRoute.GET, { token: tokens.alice });
    expect(gym.body.shop).toBe(false);
    // Orders stay reachable even when nothing is on show (e.g. the owner hid the last product).
    expect(gym.body.shopOrders).toBe(true);
    const staffGym = await callApi<{ shop?: boolean }>(gymRoute.GET, { token: tokens.owner });
    expect(staffGym.body.shop).toBe(true);
  });

  it("lets the owner add a product with a photo; desk and trainers can't", async () => {
    const body = { name: "Whey", category: "SUPPLEMENTS", priceMinor: 1000, options: ["Chocolate"], inStock: true, isVisible: true };
    expect((await callApi(staffProductsRoute.POST, { token: tokens.desk, body })).status).toBe(403);
    const created = await callApi<{ id: string }>(staffProductsRoute.POST, { token: tokens.owner, body });
    expect(created.status).toBe(201);
    productId = created.body.id;
    const form = new FormData();
    form.set("photo", new Blob([PNG], { type: "image/png" }), "p.png");
    expect((await callApi(staffPhotoRoute.POST, { token: tokens.owner, params: { productId }, form })).status).toBe(201);
    const list = await callApi<{ products: { id: string; photoUrl: string | null; isVisible: boolean }[] }>(staffProductsRoute.GET, { token: tokens.desk });
    expect(list.body.products[0]).toMatchObject({ id: productId, isVisible: true });
    expect((await callApi(staffProductsRoute.GET, { token: tokens.trainer })).status).toBe(403);
    const flags = await callApi(staffProductRoute.PATCH, { method: "PATCH", token: tokens.owner, params: { productId }, body: { inStock: true } });
    expect(flags.status).toBe(200);
  });

  it("lets a member see it, read its photo, check the cart and order", async () => {
    expect((await callApi<{ shop?: boolean }>(gymRoute.GET, { token: tokens.alice })).body.shop).toBe(true);
    const catalog = await callApi<{ products: { id: string; photoUrl: string | null; priceMinor: number }[] }>(catalogRoute.GET, { token: tokens.alice });
    expect(catalog.body.products).toHaveLength(1);
    const url = new URL(catalog.body.products[0].photoUrl!, "http://localhost");
    const fileId = url.pathname.split("/").pop()!;
    const { NextRequest } = await import("next/server");
    const photo = await filesRoute.GET(new NextRequest(url), { params: Promise.resolve({ fileId }) });
    expect(photo.status).toBe(200);

    const check = await callApi<{ lines: { problem: string | null }[]; totalMinor: number }>(cartCheckRoute.POST, { token: tokens.alice, body: { lines: [{ productId, option: null, quantity: 1 }] } });
    expect(check.body.lines[0].problem).toBe("option_needed");
    const placed = await callApi<{ id: string; number: number; status: string; placedAt: string }>(memberOrdersRoute.POST, { token: tokens.alice, body: { lines: [{ productId, option: "Chocolate", quantity: 2 }], note: "Evening" } });
    expect(placed.status).toBe(201);
    expect(placed.body).toMatchObject({ number: 1001, status: "PLACED" });
    orderId = placed.body.id;
    const mine = await callApi<{ orders: { id: string }[] }>(memberOrdersRoute.GET, { token: tokens.alice });
    expect(mine.body.orders.map((o) => o.id)).toEqual([orderId]);
  });

  it("keeps a member out of another member's order", async () => {
    expect((await callApi(memberOrderRoute.GET, { token: tokens.anil, params: { orderId } })).status).toBe(404);
    expect((await callApi(memberCancelRoute.POST, { token: tokens.anil, params: { orderId } })).status).toBe(404);
    expect((await callApi(staffReadyRoute.POST, { token: tokens.ownerB, params: { orderId } })).status).toBe(404);
  });

  it("lets the desk mark ready and collect; trainers are refused", async () => {
    expect((await callApi(staffReadyRoute.POST, { token: tokens.trainer, params: { orderId } })).status).toBe(403);
    const list = await callApi<{ orders: { id: string }[]; counts: Record<string, number> }>(staffOrdersRoute.GET, { token: tokens.desk, query: { status: "PLACED" } });
    expect(list.body.counts.PLACED).toBe(1);
    expect((await callApi<{ status: string }>(staffReadyRoute.POST, { token: tokens.desk, params: { orderId } })).body.status).toBe("READY");
    const done = await callApi<{ status: string }>(staffCollectRoute.POST, { token: tokens.desk, params: { orderId }, body: { method: "TRANSFER", reference: "UPI-1" } });
    expect(done.body.status).toBe("COLLECTED");
    const again = await callApi(staffCollectRoute.POST, { token: tokens.desk, params: { orderId }, body: { method: "CASH" } });
    expect(again.status).toBe(409);
  });

  it("lets staff cancel with a reason, and members cancel a placed order", async () => {
    const a = await callApi<{ id: string }>(memberOrdersRoute.POST, { token: tokens.alice, body: { lines: [{ productId, option: "Chocolate", quantity: 1 }] } });
    expect((await callApi<{ status: string }>(memberCancelRoute.POST, { token: tokens.alice, params: { orderId: a.body.id } })).body.status).toBe("CANCELLED");
    const b = await callApi<{ id: string }>(memberOrdersRoute.POST, { token: tokens.alice, body: { lines: [{ productId, option: "Chocolate", quantity: 1 }] } });
    const c = await callApi<{ cancelReason: string }>(staffCancelRoute.POST, { token: tokens.desk, params: { orderId: b.body.id }, body: { reason: "Sold out" } });
    expect(c.body.cancelReason).toBe("Sold out");
  });

  it("archives a product", async () => {
    expect((await callApi(staffProductRoute.DELETE, { method: "DELETE", token: tokens.owner, params: { productId } })).status).toBe(200);
    expect((await callApi<{ products: unknown[] }>(catalogRoute.GET, { token: tokens.alice })).body.products).toHaveLength(0);
  });

  it("refuses everything when the plan has no shop", async () => {
    await getOwnerDb().platformPlan.update({ where: { code: "TEST" }, data: { featureShop: false } });
    try {
      expect((await callApi<{ shop?: boolean }>(gymRoute.GET, { token: tokens.alice })).body.shop).toBe(false);
      expect((await callApi(catalogRoute.GET, { token: tokens.alice })).status).toBe(402);
      expect((await callApi(staffOrdersRoute.GET, { token: tokens.desk })).status).toBe(402);
    } finally {
      await getOwnerDb().platformPlan.update({ where: { code: "TEST" }, data: { featureShop: true } });
    }
  });
});
