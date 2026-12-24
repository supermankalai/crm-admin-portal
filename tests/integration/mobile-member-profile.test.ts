import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as fileRoute from "@/app/api/mobile/v1/files/[fileId]/route";
import * as cardRoute from "@/app/api/mobile/v1/member/card/route";
import * as genderRoute from "@/app/api/mobile/v1/member/profile/gender/route";
import * as photoRoute from "@/app/api/mobile/v1/member/profile/photo/route";
import * as loginRoute from "@/app/api/mobile/v1/auth/login/route";
import * as selectGymRoute from "@/app/api/mobile/v1/auth/select-gym/route";
import { hashPassword } from "@/server/auth/password";
import { appDb } from "@/server/db/client";
import { getStorage } from "@/server/storage";
import { createTwoGyms, type World } from "../support/fixtures";
import { callApi, device } from "../support/mobile-api";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Members set their own profile photo and gender in the app (the Home member card). */

const PASSWORD = "Profile-Pass-2026";
let w: World;
const m: Record<string, { memberId: string; userId: string; email: string; token: string }> = {};
type Card = { member: { name: string; photoUrl: string | null; gender: string | null } };

async function member(key: string, gymId: string, slug: string, n: number) {
  const db = getOwnerDb();
  const email = `${key}@profile.test`;
  const row = await db.member.create({ data: { gymId, memberNumber: 300 + n, firstName: key[0].toUpperCase() + key.slice(1), lastName: "Test", email, checkInCode: `PROF${String(n).padStart(6, "0")}` } });
  const u = await db.user.create({ data: { email, name: `${key} test`, passwordHash: await hashPassword(PASSWORD) } });
  await db.memberAccount.create({ data: { gymId, memberId: row.id, userId: u.id } });
  const l = await callApi<{ accessToken: string }>(loginRoute.POST, { body: { identifier: email, password: PASSWORD, device: device() } });
  const s = await callApi<{ accessToken: string }>(selectGymRoute.POST, { token: l.body.accessToken, body: { gymSlug: slug } });
  m[key] = { memberId: row.id, userId: u.id, email, token: s.body.accessToken };
}

const image = (colour: string) => sharp({ create: { width: 300, height: 300, channels: 3, background: colour } }).jpeg().toBuffer();
async function upload(token: string, bytes: Buffer, type = "image/jpeg") {
  const form = new FormData();
  form.append("photo", new Blob([new Uint8Array(bytes)], { type }), "me.jpg");
  return callApi<{ photoUrl: string }>(photoRoute.POST, { token, form });
}
async function fetchFile(path: string) {
  const url = new URL(path, "http://localhost");
  const fileId = decodeURIComponent(url.pathname.split("/").pop()!);
  const res = await fileRoute.GET(new NextRequest(url), { params: Promise.resolve({ fileId }) });
  return { status: res.status, type: res.headers.get("content-type") };
}
const card = async (token: string) => (await callApi<Card>(cardRoute.GET, { token })).body;
const photoOf = async (memberId: string) => getOwnerDb().member.findUniqueOrThrow({ where: { id: memberId }, select: { photoFileId: true, gender: true, photo: { select: { storageKey: true, uploadedById: true } } } });

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const plan = await db.platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100 } });
  for (const g of [w.gymA, w.gymB]) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE" } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  await member("ana", w.gymA.id, "gym-a", 1);
  await member("ben", w.gymA.id, "gym-a", 2);
});

afterAll(async () => {
  vi.restoreAllMocks();
  await appDb.$disconnect();
  await disconnectAll();
});

describe("profile photo", () => {
  it("starts empty, then a member sets their own photo and sees it on the card", async () => {
    expect((await card(m.ana.token)).member).toMatchObject({ name: "Ana Test", photoUrl: null, gender: null });
    const r = await upload(m.ana.token, await image("#16a34a"));
    expect(r.status).toBe(201);
    expect(r.body.photoUrl).toMatch(/^\/api\/mobile\/v1\/files\//);
    const c = await card(m.ana.token);
    expect(c.member.photoUrl).toMatch(/^\/api\/mobile\/v1\/files\//);
    expect(await fetchFile(c.member.photoUrl!)).toEqual({ status: 200, type: "image/jpeg" });
    const row = await photoOf(m.ana.memberId);
    expect(row.photo?.uploadedById).toBeNull();
    const audit = await getOwnerDb().auditLog.findFirstOrThrow({ where: { action: "member.photo_update", entityId: m.ana.memberId } });
    expect(audit.actorType).toBe("MEMBER");
  });

  it("replacing the photo removes the old file", async () => {
    const before = await photoOf(m.ana.memberId);
    expect((await upload(m.ana.token, await image("#2563eb"))).status).toBe(201);
    const after = await photoOf(m.ana.memberId);
    expect(after.photoFileId).not.toBe(before.photoFileId);
    expect(await getOwnerDb().fileAsset.findUnique({ where: { id: before.photoFileId! } })).toBeNull();
    await expect(getStorage().get(before.photo!.storageKey)).rejects.toThrow();
  });

  it("another member can't open it, and uploading only ever changes your own photo", async () => {
    const ana = await photoOf(m.ana.memberId);
    // Ben's own signed link to Ana's file: the route re-checks what Ben may see.
    const { signedFilePath } = await import("@/server/mobile/files");
    expect((await fetchFile(signedFilePath(ana.photoFileId!, m.ben.userId, w.gymA.id))).status).toBe(404);
    expect((await upload(m.ben.token, await image("#dc2626"))).status).toBe(201);
    expect((await photoOf(m.ana.memberId)).photoFileId).toBe(ana.photoFileId);
    expect((await photoOf(m.ben.memberId)).photoFileId).not.toBeNull();
  });

  it("refuses files that aren't images", async () => {
    const r = await upload(m.ana.token, Buffer.from("<script>alert(1)</script>"));
    expect(r.status).toBe(422);
  });

  it("leaves no stored file behind when saving fails", async () => {
    const storage = getStorage();
    const realPut = storage.put.bind(storage);
    let storedKey = "";
    // The account is switched off while the upload is in flight, so the database step refuses.
    const put = vi.spyOn(storage, "put").mockImplementation(async (key, bytes) => {
      storedKey = key;
      await realPut(key, bytes);
      await getOwnerDb().memberAccount.update({ where: { memberId: m.ben.memberId }, data: { status: "DISABLED" } });
    });
    try {
      const r = await upload(m.ben.token, await image("#f59e0b"));
      expect(r.status).toBeGreaterThanOrEqual(400);
      expect(storedKey).not.toBe("");
      await expect(storage.get(storedKey)).rejects.toThrow();
    } finally {
      put.mockRestore();
      await getOwnerDb().memberAccount.update({ where: { memberId: m.ben.memberId }, data: { status: "ACTIVE" } });
    }
  });
});

describe("gender", () => {
  it("a member sets and clears their own gender", async () => {
    const r = await callApi<{ gender: string | null }>(genderRoute.PUT, { method: "PUT", token: m.ana.token, body: { gender: "FEMALE" } });
    expect(r.status).toBe(200);
    expect(r.body.gender).toBe("FEMALE");
    expect((await card(m.ana.token)).member.gender).toBe("FEMALE");
    expect((await photoOf(m.ben.memberId)).gender).toBeNull();
    expect((await callApi(genderRoute.PUT, { method: "PUT", token: m.ana.token, body: { gender: "ROBOT" } })).status).toBe(422);
    await callApi(genderRoute.PUT, { method: "PUT", token: m.ana.token, body: { gender: null } });
    expect((await card(m.ana.token)).member.gender).toBeNull();
    expect(await getOwnerDb().auditLog.count({ where: { action: "member.gender_update", entityId: m.ana.memberId } })).toBe(2);
  });
});
