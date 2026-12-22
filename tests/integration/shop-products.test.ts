import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appDb } from "@/server/db/client";
import { FeatureNotInPlanError, ForbiddenError, GymReadOnlyError, ValidationError } from "@/server/errors";
import { archiveProduct, listProducts, removeProductPhoto, saveProduct, setProductFlags, setProductPhoto } from "@/server/services/shop/products";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Gym shop products: owners and managers manage them; plan flag and read-only rules apply. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const whey = { name: "Whey Protein", description: null, category: "SUPPLEMENTS" as const, priceMinor: 249900, options: ["Chocolate", "Vanilla"], inStock: true, isVisible: true };
// 1×1 transparent PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

let w: World;
let ownerA: TenantContext;
let deskA: TenantContext;
let productId = "";

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const plan = await db.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", currency: "INR" } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

const withoutShop = (ctx: TenantContext): TenantContext => ({ ...ctx, plan: ctx.plan && { ...ctx.plan, features: { ...ctx.plan.features, shop: false } } });

describe("managing products", () => {
  it("lets the owner add a product in the gym's currency", async () => {
    productId = (await saveProduct(ownerA, whey, meta)).id;
    const [p] = await listProducts(ownerA);
    expect(p).toMatchObject({ id: productId, name: "Whey Protein", currency: "INR", priceMinor: 249900, options: ["Chocolate", "Vanilla"], inStock: true, isVisible: true });
  });

  it("edits an existing product", async () => {
    await saveProduct(ownerA, { ...whey, id: productId, priceMinor: 199900 }, meta);
    expect((await listProducts(ownerA))[0].priceMinor).toBe(199900);
  });

  it("refuses front desk, plans without the shop and support sessions", async () => {
    await expect(saveProduct(deskA, whey, meta)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveProduct(withoutShop(ownerA), whey, meta)).rejects.toBeInstanceOf(FeatureNotInPlanError);
    await expect(listProducts(withoutShop(ownerA))).rejects.toBeInstanceOf(FeatureNotInPlanError);
    await expect(saveProduct({ ...ownerA, supportSessionId: "support-1" }, whey, meta)).rejects.toBeInstanceOf(GymReadOnlyError);
  });

  it("toggles in stock and visible", async () => {
    await setProductFlags(ownerA, { productId, inStock: false }, meta);
    await setProductFlags(ownerA, { productId, isVisible: false }, meta);
    expect((await listProducts(ownerA))[0]).toMatchObject({ inStock: false, isVisible: false });
  });

  it("archives: hidden from the list unless archived ones are asked for", async () => {
    const extra = (await saveProduct(ownerA, { ...whey, name: "Shaker", options: [] }, meta)).id;
    await archiveProduct(ownerA, extra, meta);
    expect((await listProducts(ownerA)).map((p) => p.id)).not.toContain(extra);
    expect((await listProducts(ownerA, { includeArchived: true })).map((p) => p.id)).toContain(extra);
  });

  it("doesn't let gym B touch gym A's product", async () => {
    const ownerB = (await resolveTenant({ id: w.users.ownerB.id, name: "Owner B", email: w.users.ownerB.email, isSuperAdmin: false }, "gym-b"))!;
    await expect(setProductFlags(ownerB, { productId, inStock: true }, meta)).rejects.toThrow();
  });
});

describe("product photos", () => {
  it("rejects a non-image and a file over 2 MB", async () => {
    await expect(setProductPhoto(ownerA, productId, Buffer.from("not an image"), meta)).rejects.toBeInstanceOf(ValidationError);
    const big = Buffer.concat([PNG, Buffer.alloc(3 * 1024 * 1024)]);
    await expect(setProductPhoto(ownerA, productId, big, meta)).rejects.toBeInstanceOf(ValidationError);
  });

  it("stores a PNG and replaces the old file record", async () => {
    const first = await setProductPhoto(ownerA, productId, PNG, meta);
    const second = await setProductPhoto(ownerA, productId, PNG, meta);
    const db = getOwnerDb();
    expect(await db.fileAsset.count({ where: { id: first.photoId } })).toBe(0);
    expect(await db.fileAsset.findUnique({ where: { id: second.photoId }, select: { kind: true } })).toEqual({ kind: "PRODUCT_PHOTO" });
    expect((await listProducts(ownerA))[0].photoId).toBe(second.photoId);
    await removeProductPhoto(ownerA, productId, meta);
    expect((await listProducts(ownerA))[0].photoId).toBeNull();
    expect(await db.fileAsset.count({ where: { id: second.photoId } })).toBe(0);
  });
});
