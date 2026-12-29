import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import * as loginRoute from "@/app/api/mobile/v1/auth/login/route";
import * as selectGymRoute from "@/app/api/mobile/v1/auth/select-gym/route";
import * as filesRoute from "@/app/api/mobile/v1/files/[fileId]/route";
import * as gymRoute from "@/app/api/mobile/v1/gym/route";
import * as bannersRoute from "@/app/api/mobile/v1/member/home/banners/route";
import * as summaryRoute from "@/app/api/mobile/v1/member/home/summary/route";
import { addDays, fromDateString, localDate } from "@/domain/dates";
import { hashPassword } from "@/server/auth/password";
import { appDb } from "@/server/db/client";
import { getStorage } from "@/server/storage";
import { createTwoGyms, type World } from "../support/fixtures";
import { callApi, device } from "../support/mobile-api";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** The member app's home screen over the mobile API. */

const PASSWORD = "Home-Pass-2026";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
let w: World;
const tokens: Record<string, string> = {};
let imageId = "";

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
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", currency: "INR", timezone: "Asia/Kolkata", phone: g === w.gymA ? "+91 98765 43210" : null, address: g === w.gymA ? "12 MG Road, Chennai" : null } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  const hash = await hashPassword(PASSWORD);
  await db.user.updateMany({ data: { passwordHash: hash } });
  for (const [email, gymId, memberId] of [["alice@home.test", w.gymA.id, w.memberA.id], ["bob@home.test", w.gymB.id, w.memberB.id]] as const) {
    const u = await db.user.create({ data: { email, name: email, passwordHash: hash } });
    await db.memberAccount.create({ data: { gymId, memberId, userId: u.id } });
  }
  const today = localDate(new Date(), "Asia/Kolkata");
  const monthly = await db.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 100, durationDays: 30 } });
  await db.membership.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, planId: monthly.id, startDate: fromDateString(addDays(today, -3)), endDate: fromDateString(addDays(today, 9)), priceMinor: 100 } });
  const loc = await db.location.create({ data: { gymId: w.gymA.id, name: "Main" } });
  await db.checkIn.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, locationId: loc.id, method: "QR", result: "ALLOWED" } });

  const key = `${w.gymA.id}/home-banner/test-${Date.now()}.png`;
  await getStorage().put(key, PNG);
  imageId = (await db.fileAsset.create({ data: { gymId: w.gymA.id, kind: "HOME_BANNER", storageKey: key, mimeType: "image/png", sizeBytes: PNG.length, sha256: "x", uploadedById: w.staff.ownerA.id } })).id;
  await db.homeBanner.create({ data: { gymId: w.gymA.id, kind: "IMAGE", altText: "Protein poster", imageFileId: imageId, action: "SHOP", createdById: w.staff.ownerA.id, sortOrder: 0 } });
  await db.homeBanner.create({ data: { gymId: w.gymA.id, kind: "DESIGNED", theme: "DARK", title: "New HIIT class", action: "CLASSES", createdById: w.staff.ownerA.id, sortOrder: 1 } });
  await db.homeBanner.create({ data: { gymId: w.gymB.id, kind: "DESIGNED", theme: "BRAND", title: "Gym B offer", createdById: w.staff.ownerB.id } });

  tokens.alice = await token("alice@home.test");
  tokens.bob = await token("bob@home.test", "gym-b");
  tokens.owner = await token(w.users.ownerA.email);
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

type Banner = { id: string; title: string | null; imageUrl: string | null; imageKey: string | null; buttonText: string; action: string };

describe("home over the mobile API", () => {
  it("a member gets live banners with a working image link", async () => {
    const r = await callApi<{ banners: Banner[] }>(bannersRoute.GET, { token: tokens.alice });
    expect(r.status).toBe(200);
    expect(r.body.banners.map((b) => b.title ?? b.imageKey)).toEqual([imageId, "New HIIT class"]);
    expect(r.body.banners[1]).toMatchObject({ action: "CLASSES", buttonText: "See classes", imageUrl: null });
    const url = new URL(r.body.banners[0].imageUrl!, "http://localhost");
    const file = await filesRoute.GET(new NextRequest(url), { params: Promise.resolve({ fileId: url.pathname.split("/").pop()! }) });
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("image/png");
  });

  it("a member of gym B gets gym B banners only", async () => {
    const r = await callApi<{ banners: Banner[] }>(bannersRoute.GET, { token: tokens.bob });
    expect(r.body.banners.map((b) => b.title)).toEqual(["Gym B offer"]);
    // Gym A's banner image is not theirs to open, even with gym A's file id.
    const a = await callApi<{ banners: Banner[] }>(bannersRoute.GET, { token: tokens.alice });
    const url = new URL(a.body.banners[0].imageUrl!, "http://localhost");
    url.searchParams.set("u", "someone-else");
    const file = await filesRoute.GET(new NextRequest(url), { params: Promise.resolve({ fileId: imageId }) });
    expect(file.status).not.toBe(200);
  });

  it("staff tokens get 403 on member home endpoints", async () => {
    expect((await callApi(bannersRoute.GET, { token: tokens.owner })).status).toBe(403);
    expect((await callApi(summaryRoute.GET, { token: tokens.owner })).status).toBe(403);
    expect((await callApi(bannersRoute.GET, {})).status).toBe(401);
  });

  it("summary returns plan, visits and next class", async () => {
    const r = await callApi<{ planName: string | null; state: string; daysLeft: number | null; visitsThisMonth: number; nextClass: unknown }>(summaryRoute.GET, { token: tokens.alice });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ planName: "Monthly", state: "active", daysLeft: 10, visitsThisMonth: 1, nextClass: null, freezeRequest: null });
  });

  it("current gym carries phone and address for members", async () => {
    const a = await callApi<{ phone?: string | null; address?: string | null }>(gymRoute.GET, { token: tokens.alice });
    expect(a.body).toMatchObject({ phone: "+91 98765 43210", address: "12 MG Road, Chennai" });
    const b = await callApi<{ phone?: string | null; address?: string | null }>(gymRoute.GET, { token: tokens.bob });
    expect(b.body).toMatchObject({ phone: null, address: null });
  });
});
