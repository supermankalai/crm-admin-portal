import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { localDate } from "@/domain/dates";
import { appDb } from "@/server/db/client";
import { ForbiddenError, GymReadOnlyError, NotFoundError, ValidationError } from "@/server/errors";
import { deleteBanner, moveBanner, saveBanner, setBannerActive, setBannerImage } from "@/server/services/banners/manage";
import { bannerTargetOptions, listBanners } from "@/server/services/banners/views";
import { getStorage } from "@/server/storage";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Home banners: owners and managers manage them; at most 5 on at once. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
// 1×1 transparent PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
const designed = (title: string, extra: Record<string, unknown> = {}) =>
  ({ kind: "DESIGNED", title, label: null, subtitle: null, theme: "BRAND", action: "NONE", productId: null, announcementId: null, buttonText: null, startsOn: null, endsOn: null, isActive: true, ...extra }) as const;

let w: World;
let ownerA: TenantContext;
let ownerB: TenantContext;
let deskA: TenantContext;
let trainerA: TenantContext;

const day = (offset: number) => localDate(new Date(Date.now() + offset * 86_400_000), "Asia/Kolkata");

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const plan = await db.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", currency: "INR", timezone: "Asia/Kolkata" } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  const trainerUser = await db.user.create({ data: { name: "Trainer A", email: "trainer.banner@test.example", passwordHash: "$argon2id$placeholder" } });
  await db.staffMember.create({ data: { gymId: w.gymA.id, userId: trainerUser.id, role: "TRAINER" } });
  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  ownerB = (await resolveTenant(u(w.users.ownerB), "gym-b"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  trainerA = (await resolveTenant(u(trainerUser), "gym-a"))!;
});

beforeEach(async () => {
  await getOwnerDb().homeBanner.deleteMany({});
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("managing banners", () => {
  it("owner creates a designed banner; desk and trainer can't", async () => {
    const { id } = await saveBanner(ownerA, designed("Summer sale"), meta);
    const list = await listBanners(ownerA);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id, kind: "DESIGNED", title: "Summer sale", theme: "BRAND", status: "live", imageUrl: null });
    await expect(saveBanner(deskA, designed("Nope"), meta)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveBanner(trainerA, designed("Nope"), meta)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listBanners(deskA)).rejects.toBeInstanceOf(ForbiddenError);
    const audit = await getOwnerDb().auditLog.findFirst({ where: { action: "home_banner.save", entityId: id } });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit!.changes)).not.toContain("Summer sale");
  });

  it("edits a banner and refuses another gym's", async () => {
    const { id } = await saveBanner(ownerA, designed("Old"), meta);
    await saveBanner(ownerA, designed("New", { subtitle: "Now 20% off" }), meta, id);
    expect((await listBanners(ownerA))[0]).toMatchObject({ title: "New", subtitle: "Now 20% off" });
    await expect(saveBanner(ownerB, designed("Theirs"), meta, id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("editing a banner never switches it on or off (only the switch does)", async () => {
    const { id } = await saveBanner(ownerA, designed("Paused offer"), meta);
    await setBannerActive(ownerA, id, false, meta);
    // A form opened before the switch still says isActive: true.
    await saveBanner(ownerA, designed("Paused offer, new title", { isActive: true }), meta, id);
    expect((await listBanners(ownerA))[0]).toMatchObject({ title: "Paused offer, new title", isActive: false, status: "off" });
  });

  it("the 6th active banner is refused, a scheduled one counts, an ended one doesn't", async () => {
    for (let i = 0; i < 4; i++) await saveBanner(ownerA, designed(`On ${i}`), meta);
    await saveBanner(ownerA, designed("Ended", { startsOn: day(-10), endsOn: day(-1) }), meta);
    await saveBanner(ownerA, designed("Later", { startsOn: day(3) }), meta);
    const err = await saveBanner(ownerA, designed("Sixth"), meta).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.message).toBe("You can have up to 5 banners on at once. Turn one off first.");
    // Saving it switched off is fine.
    await expect(saveBanner(ownerA, designed("Off", { isActive: false }), meta)).resolves.toHaveProperty("id");
    const statuses = (await listBanners(ownerA)).map((b) => b.status).sort();
    expect(statuses).toEqual(["ended", "live", "live", "live", "live", "off", "scheduled"]);
  });

  it("concurrent activation keeps the cap at 5", async () => {
    for (let i = 0; i < 4; i++) await saveBanner(ownerA, designed(`On ${i}`), meta);
    const a = await saveBanner(ownerA, designed("Banner A", { isActive: false }), meta);
    const b = await saveBanner(ownerA, designed("Banner B", { isActive: false }), meta);
    // Open enough pooled connections first, so the calls really run side by side.
    await Promise.all(Array.from({ length: 8 }, () => listBanners(ownerA)));
    const results = await Promise.allSettled([setBannerActive(ownerA, a.id, true, meta), setBannerActive(ownerA, b.id, true, meta)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(ValidationError);
    expect(await getOwnerDb().homeBanner.count({ where: { gymId: w.gymA.id, isActive: true } })).toBe(5);
  });

  it("many staff switching banners on at once never pass 5", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 8; i++) ids.push((await saveBanner(ownerA, designed(`Off ${i}`, { isActive: false }), meta)).id);
    await Promise.all(Array.from({ length: 8 }, () => listBanners(ownerA)));
    const results = await Promise.allSettled(ids.map((id) => setBannerActive(ownerA, id, true, meta)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    expect(await getOwnerDb().homeBanner.count({ where: { gymId: w.gymA.id, isActive: true } })).toBe(5);
  });

  it("checks the target belongs to this gym and members can see it", async () => {
    const db = getOwnerDb();
    const theirs = await db.shopProduct.create({ data: { gymId: w.gymB.id, name: "B whey", category: "SUPPLEMENTS", priceMinor: 100, currency: "INR", options: [] } });
    const staffOnly = await db.announcement.create({ data: { gymId: w.gymA.id, title: "Staff meeting", body: "x", audience: "STAFF", createdById: w.staff.ownerA.id } });
    const err1 = await saveBanner(ownerA, designed("Their product", { action: "PRODUCT", productId: theirs.id }), meta).catch((e) => e);
    expect(err1).toBeInstanceOf(ValidationError);
    expect(err1.fieldErrors.productId).toBeDefined();
    const err2 = await saveBanner(ownerA, designed("Staff news", { action: "ANNOUNCEMENT", announcementId: staffOnly.id }), meta).catch((e) => e);
    expect(err2).toBeInstanceOf(ValidationError);
    expect(err2.fieldErrors.announcementId).toBeDefined();
  });

  it("listBanners marks a banner whose product was archived as target_missing", async () => {
    const db = getOwnerDb();
    const whey = await db.shopProduct.create({ data: { gymId: w.gymA.id, name: "Whey", category: "SUPPLEMENTS", priceMinor: 249900, currency: "INR", options: [] } });
    const news = await db.announcement.create({ data: { gymId: w.gymA.id, title: "Diwali hours", body: "x", audience: "MEMBERS", createdById: w.staff.ownerA.id } });
    await saveBanner(ownerA, designed("Whey deal", { action: "PRODUCT", productId: whey.id }), meta);
    await saveBanner(ownerA, designed("Read", { action: "ANNOUNCEMENT", announcementId: news.id }), meta);
    let list = await listBanners(ownerA);
    expect(list.map((b) => [b.status, b.productName, b.announcementTitle])).toEqual([
      ["live", "Whey", null],
      ["live", null, "Diwali hours"],
    ]);
    await db.shopProduct.update({ where: { id: whey.id }, data: { deletedAt: new Date() } });
    await db.announcement.delete({ where: { id: news.id } });
    list = await listBanners(ownerA);
    expect(list.map((b) => b.status)).toEqual(["target_missing", "target_missing"]);
  });

  it("target options list this gym's products and the announcements members can see", async () => {
    const db = getOwnerDb();
    await db.shopProduct.create({ data: { gymId: w.gymA.id, name: "Shaker", category: "ACCESSORIES", priceMinor: 1, currency: "INR", options: [] } });
    await db.shopProduct.create({ data: { gymId: w.gymA.id, name: "Archived bar", category: "SUPPLEMENTS", priceMinor: 1, currency: "INR", options: [], deletedAt: new Date() } });
    await db.shopProduct.create({ data: { gymId: w.gymB.id, name: "Gym B tee", category: "APPAREL", priceMinor: 1, currency: "INR", options: [] } });
    await db.announcement.create({ data: { gymId: w.gymA.id, title: "Holiday hours", body: "x", audience: "MEMBERS", createdById: w.staff.ownerA.id } });
    await db.announcement.create({ data: { gymId: w.gymA.id, title: "Rota", body: "x", audience: "STAFF", createdById: w.staff.ownerA.id } });
    const o = await bannerTargetOptions(ownerA);
    expect(o.products.map((p) => p.name)).toContain("Shaker");
    expect(o.products.map((p) => p.name)).not.toContain("Archived bar");
    expect(o.products.map((p) => p.name)).not.toContain("Gym B tee");
    expect(o.announcements.map((a) => a.name)).toContain("Holiday hours");
    expect(o.announcements.map((a) => a.name)).not.toContain("Rota");
    await expect(bannerTargetOptions(deskA)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("move swaps order", async () => {
    const one = await saveBanner(ownerA, designed("One"), meta);
    const two = await saveBanner(ownerA, designed("Two"), meta);
    await moveBanner(ownerA, two.id, "up", meta);
    expect((await listBanners(ownerA)).map((b) => b.id)).toEqual([two.id, one.id]);
    // Already first: nothing changes.
    await moveBanner(ownerA, two.id, "up", meta);
    expect((await listBanners(ownerA)).map((b) => b.id)).toEqual([two.id, one.id]);
  });

  it("delete hides it and removes the image file", async () => {
    const { id } = await saveBanner(ownerA, { kind: "IMAGE", altText: "Protein sale poster", action: "NONE", productId: null, announcementId: null, buttonText: null, startsOn: null, endsOn: null, isActive: true }, meta);
    const { imageFileId } = await setBannerImage(ownerA, id, PNG, meta);
    const asset = await getOwnerDb().fileAsset.findUniqueOrThrow({ where: { id: imageFileId } });
    expect(asset.kind).toBe("HOME_BANNER");
    expect((await listBanners(ownerA))[0].imageUrl).toBe(`/api/g/gym-a/files/${imageFileId}`);
    await deleteBanner(ownerA, id, meta);
    expect(await listBanners(ownerA)).toEqual([]);
    expect(await getOwnerDb().fileAsset.count({ where: { id: imageFileId } })).toBe(0);
    await expect(getStorage().get(asset.storageKey)).rejects.toThrow();
  });

  it("replacing an image removes the old file", async () => {
    const { id } = await saveBanner(ownerA, { kind: "IMAGE", altText: "Poster", action: "NONE", productId: null, announcementId: null, buttonText: null, startsOn: null, endsOn: null, isActive: true }, meta);
    const first = await setBannerImage(ownerA, id, PNG, meta);
    const firstKey = (await getOwnerDb().fileAsset.findUniqueOrThrow({ where: { id: first.imageFileId } })).storageKey;
    const second = await setBannerImage(ownerA, id, PNG, meta);
    expect(second.imageFileId).not.toBe(first.imageFileId);
    expect(await getOwnerDb().fileAsset.count({ where: { id: first.imageFileId } })).toBe(0);
    await expect(getStorage().get(firstKey)).rejects.toThrow();
  });

  it("a support session can't write", async () => {
    const support = { ...ownerA, supportSessionId: "support-1" };
    await expect(saveBanner(support, designed("Support"), meta)).rejects.toBeInstanceOf(GymReadOnlyError);
    const { id } = await saveBanner(ownerA, designed("Mine"), meta);
    await expect(setBannerActive(support, id, false, meta)).rejects.toBeInstanceOf(GymReadOnlyError);
    await expect(moveBanner(support, id, "down", meta)).rejects.toBeInstanceOf(GymReadOnlyError);
    await expect(deleteBanner(support, id, meta)).rejects.toBeInstanceOf(GymReadOnlyError);
    await expect(setBannerImage(support, id, PNG, meta)).rejects.toBeInstanceOf(GymReadOnlyError);
  });

  it("image must be a real image under 2 MB", async () => {
    const { id } = await saveBanner(ownerA, { kind: "IMAGE", altText: "Poster", action: "NONE", productId: null, announcementId: null, buttonText: null, startsOn: null, endsOn: null, isActive: true }, meta);
    await expect(setBannerImage(ownerA, id, Buffer.from("not an image"), meta)).rejects.toBeInstanceOf(ValidationError);
    const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
    await expect(setBannerImage(ownerA, id, big, meta)).rejects.toBeInstanceOf(ValidationError);
    // Not this gym's banner: not found, before the file is looked at.
    await expect(setBannerImage(ownerB, id, Buffer.from("junk"), meta)).rejects.toBeInstanceOf(NotFoundError);
  });
});
