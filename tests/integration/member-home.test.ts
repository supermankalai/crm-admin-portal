import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, fromDateString, localDate, monthBounds } from "@/domain/dates";
import { appDb } from "@/server/db/client";
import { memberMembership } from "@/server/services/member-app";
import { memberHomeBanners, memberHomeSummary } from "@/server/services/member-home";
import { resolveMemberContext, type MemberContext } from "@/server/tenant/member";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** What the member app's home screen shows: live banners and a short summary. */

const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
let w: World;
let alice: MemberContext; // active monthly plan
let carol: MemberContext; // frozen today
let dave: MemberContext; // no plan
let locationId = "";
let planId = "";

async function memberUser(n: number, key: string) {
  const db = getOwnerDb();
  const email = `${key}@home.test`;
  const m = await db.member.create({ data: { gymId: w.gymA.id, memberNumber: 200 + n, firstName: key, lastName: "Test", email, checkInCode: `HOME${String(n).padStart(6, "0")}` } });
  const u = await db.user.create({ data: { email, name: key, passwordHash: "$argon2id$x" } });
  await db.memberAccount.create({ data: { gymId: w.gymA.id, memberId: m.id, userId: u.id } });
  return { memberId: m.id, ctx: (await resolveMemberContext({ id: u.id, name: key, email, isSuperAdmin: false }, { slug: "gym-a" }))! };
}

const banner = (title: string, extra: Record<string, unknown> = {}) => ({
  gymId: w.gymA.id, kind: "DESIGNED" as const, theme: "BRAND" as const, title, createdById: w.staff.ownerA.id, ...extra,
});

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const plan = await db.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", currency: "INR", timezone: TZ } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  planId = (await db.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 100, durationDays: 30 } })).id;
  locationId = (await db.location.create({ data: { gymId: w.gymA.id, name: "Main" } })).id;
  const a = await memberUser(1, "alice");
  const c = await memberUser(2, "carol");
  const d = await memberUser(3, "dave");
  alice = a.ctx;
  carol = c.ctx;
  dave = d.ctx;
  await db.membership.create({ data: { gymId: w.gymA.id, memberId: a.memberId, planId, startDate: fromDateString(addDays(today(), -5)), endDate: fromDateString(addDays(today(), 24)), priceMinor: 100 } });
  const frozen = await db.membership.create({ data: { gymId: w.gymA.id, memberId: c.memberId, planId, startDate: fromDateString(addDays(today(), -5)), endDate: fromDateString(addDays(today(), 24)), priceMinor: 100, status: "FROZEN" } });
  await db.membershipFreeze.create({ data: { gymId: w.gymA.id, membershipId: frozen.id, startDate: fromDateString(addDays(today(), -1)), endDate: fromDateString(addDays(today(), 3)) } });
});

beforeEach(async () => {
  await getOwnerDb().homeBanner.deleteMany({});
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("home banners for members", () => {
  it("members see live banners in order, with product details", async () => {
    const db = getOwnerDb();
    const whey = await db.shopProduct.create({ data: { gymId: w.gymA.id, name: "Whey", category: "SUPPLEMENTS", priceMinor: 249900, currency: "INR", options: ["Chocolate"] } });
    await db.homeBanner.create({ data: banner("Second", { sortOrder: 1, action: "SHOP" }) });
    await db.homeBanner.create({ data: banner("First", { sortOrder: 0, action: "PRODUCT", productId: whey.id, buttonText: "Grab it" }) });
    await db.homeBanner.create({ data: banner("Plain", { sortOrder: 2 }) });
    await db.homeBanner.create({ data: banner("Off", { sortOrder: 3, isActive: false }) });
    await db.homeBanner.create({ data: banner("Deleted", { sortOrder: 4, deletedAt: new Date() }) });
    const { banners } = await memberHomeBanners(alice);
    expect(banners.map((b) => b.title)).toEqual(["First", "Second", "Plain"]);
    expect(banners[0]).toMatchObject({ buttonText: "Grab it", product: { id: whey.id, name: "Whey", priceMinor: 249900, currency: "INR", options: ["Chocolate"], inStock: true }, imageUrl: null, imageKey: null });
    expect(banners[1]).toMatchObject({ action: "SHOP", buttonText: "Shop now", product: null });
    expect(banners[2]).toMatchObject({ action: "NONE", buttonText: "" });
  });

  it("signs image links and leaves out image banners with no picture yet", async () => {
    const db = getOwnerDb();
    const asset = await db.fileAsset.create({ data: { gymId: w.gymA.id, kind: "HOME_BANNER", storageKey: `${w.gymA.id}/home-banner/x.png`, mimeType: "image/png", sizeBytes: 10, sha256: "x", uploadedById: w.staff.ownerA.id } });
    await db.homeBanner.create({ data: { gymId: w.gymA.id, kind: "IMAGE", altText: "Poster", imageFileId: asset.id, createdById: w.staff.ownerA.id, sortOrder: 0 } });
    await db.homeBanner.create({ data: { gymId: w.gymA.id, kind: "IMAGE", altText: "Not uploaded", createdById: w.staff.ownerA.id, sortOrder: 1 } });
    const { banners } = await memberHomeBanners(alice);
    expect(banners).toHaveLength(1);
    expect(banners[0].imageKey).toBe(asset.id);
    expect(banners[0].imageUrl).toMatch(new RegExp(`/api/mobile/v1/files/${asset.id}\\?`));
  });

  it("skips banners whose target is gone", async () => {
    const db = getOwnerDb();
    const archived = await db.shopProduct.create({ data: { gymId: w.gymA.id, name: "Old", category: "SUPPLEMENTS", priceMinor: 1, currency: "INR", options: [], deletedAt: new Date() } });
    const hidden = await db.shopProduct.create({ data: { gymId: w.gymA.id, name: "Hidden", category: "SUPPLEMENTS", priceMinor: 1, currency: "INR", options: [], isVisible: false } });
    const live = await db.shopProduct.create({ data: { gymId: w.gymA.id, name: "Live", category: "SUPPLEMENTS", priceMinor: 1, currency: "INR", options: [] } });
    const staffNews = await db.announcement.create({ data: { gymId: w.gymA.id, title: "Staff", body: "x", audience: "STAFF", createdById: w.staff.ownerA.id } });
    const news = await db.announcement.create({ data: { gymId: w.gymA.id, title: "News", body: "x", audience: "EVERYONE", createdById: w.staff.ownerA.id } });
    await db.homeBanner.create({ data: banner("Archived", { action: "PRODUCT", productId: archived.id }) });
    await db.homeBanner.create({ data: banner("Hidden", { action: "PRODUCT", productId: hidden.id }) });
    await db.homeBanner.create({ data: banner("Live product", { action: "PRODUCT", productId: live.id }) });
    await db.homeBanner.create({ data: banner("Staff only", { action: "ANNOUNCEMENT", announcementId: staffNews.id }) });
    await db.homeBanner.create({ data: banner("Deleted news", { action: "ANNOUNCEMENT", announcementId: "gone-announcement-id" }) });
    await db.homeBanner.create({ data: banner("News", { action: "ANNOUNCEMENT", announcementId: news.id }) });
    await db.homeBanner.create({ data: banner("Shop", { action: "SHOP" }) });
    expect((await memberHomeBanners(alice)).banners.map((b) => b.title).sort()).toEqual(["Live product", "News", "Shop"]);
    // A plan without the shop: product and shop banners go too.
    const noShop: MemberContext = { ...alice, plan: alice.plan && { ...alice.plan, features: { ...alice.plan.features, shop: false } } };
    expect((await memberHomeBanners(noShop)).banners.map((b) => b.title)).toEqual(["News"]);
  });

  it("skips scheduled and ended banners using the gym's timezone", async () => {
    // Kiritimati is UTC+14: for most of the day its date is a day ahead of UTC.
    const kiri: MemberContext = { ...alice, gym: { ...alice.gym, timezone: "Pacific/Kiritimati" } };
    const local = localDate(new Date(), "Pacific/Kiritimati");
    const db = getOwnerDb();
    await db.homeBanner.create({ data: banner("Starts today", { startsOn: fromDateString(local) }) });
    await db.homeBanner.create({ data: banner("Ends today", { endsOn: fromDateString(local) }) });
    await db.homeBanner.create({ data: banner("Tomorrow", { startsOn: fromDateString(addDays(local, 1)) }) });
    await db.homeBanner.create({ data: banner("Yesterday", { endsOn: fromDateString(addDays(local, -1)) }) });
    expect((await memberHomeBanners(kiri)).banners.map((b) => b.title).sort()).toEqual(["Ends today", "Starts today"]);
  });

  it("members of another gym see none of these", async () => {
    await getOwnerDb().homeBanner.create({ data: banner("Gym A only") });
    const bobUser = await getOwnerDb().user.create({ data: { email: "bob@home.test", name: "Bob", passwordHash: "$argon2id$x" } });
    await getOwnerDb().memberAccount.create({ data: { gymId: w.gymB.id, memberId: w.memberB.id, userId: bobUser.id } });
    const bob = (await resolveMemberContext({ id: bobUser.id, name: "Bob", email: "bob@home.test", isSuperAdmin: false }, { slug: "gym-b" }))!;
    expect((await memberHomeBanners(bob)).banners).toEqual([]);
  });
});

describe("home summary", () => {
  it("summary matches the membership screen", async () => {
    const s = await memberHomeSummary(alice);
    const m = await memberMembership(alice);
    expect(s).toMatchObject({ planName: "Monthly", state: "active", daysLeft: m.current!.daysRemaining });
    expect(await memberHomeSummary(carol)).toMatchObject({ planName: "Monthly", state: "frozen", daysLeft: null });
    expect(await memberHomeSummary(dave)).toMatchObject({ planName: null, state: "none", daysLeft: null, visitsThisMonth: 0, nextClass: null });
  });

  it("visits count this gym-local month only", async () => {
    const db = getOwnerDb();
    const { start } = monthBounds(today(), TZ);
    const at = (d: Date) => db.checkIn.create({ data: { gymId: w.gymA.id, memberId: alice.memberId, locationId, method: "QR", result: "ALLOWED", checkedInAt: d } });
    await at(new Date(start.getTime() - 60_000)); // last minute of last month, gym time
    await at(new Date(start.getTime() + 60_000));
    await at(new Date());
    await db.checkIn.create({ data: { gymId: w.gymA.id, memberId: carol.memberId, locationId, method: "QR", result: "ALLOWED" } });
    expect((await memberHomeSummary(alice)).visitsThisMonth).toBe(2);
  });

  it("next class ignores waitlisted and cancelled bookings", async () => {
    const db = getOwnerDb();
    const room = await db.room.create({ data: { gymId: w.gymA.id, locationId, name: "Studio", capacity: 30 } });
    const yoga = (await db.classType.create({ data: { gymId: w.gymA.id, name: "Yoga", color: "#22c55e", durationMinutes: 60, defaultCapacity: 10 } })).id;
    const spin = (await db.classType.create({ data: { gymId: w.gymA.id, name: "Spin", color: "#ef4444", durationMinutes: 60, defaultCapacity: 10 } })).id;
    const hiit = (await db.classType.create({ data: { gymId: w.gymA.id, name: "HIIT", color: "#3b82f6", durationMinutes: 60, defaultCapacity: 10 } })).id;
    const session = async (classTypeId: string, hoursFromNow: number) => {
      const startsAt = new Date(Date.now() + hoursFromNow * 3_600_000);
      return (await db.classSession.create({ data: { gymId: w.gymA.id, classTypeId, trainerId: w.staff.ownerA.id, roomId: room.id, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), capacity: 10 } })).id;
    };
    const past = await session(yoga, -5);
    const waitlisted = await session(spin, 2);
    const cancelled = await session(hiit, 3);
    const booked = await session(yoga, 26);
    const book = (sessionId: string, status: "BOOKED" | "WAITLISTED" | "CANCELLED" | "ATTENDED") =>
      db.booking.create({ data: { gymId: w.gymA.id, sessionId, memberId: alice.memberId, status, ...(status === "WAITLISTED" ? { waitlistPosition: 1 } : {}), ...(status === "CANCELLED" ? { cancelledAt: new Date() } : {}) } });
    await book(past, "ATTENDED");
    await book(waitlisted, "WAITLISTED");
    await book(cancelled, "CANCELLED");
    await book(booked, "BOOKED");
    const s = await memberHomeSummary(alice);
    expect(s.nextClass).toEqual({ name: "Yoga", startsAt: expect.any(String) });
    expect(new Date(s.nextClass!.startsAt).getTime()).toBeGreaterThan(Date.now() + 25 * 3_600_000);
  });
});
