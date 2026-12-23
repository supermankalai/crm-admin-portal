import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as loginRoute from "@/app/api/mobile/v1/auth/login/route";
import * as selectGymRoute from "@/app/api/mobile/v1/auth/select-gym/route";
import * as playRoute from "@/app/api/mobile/v1/member/studio/clips/[clipId]/play/route";
import * as studioRoute from "@/app/api/mobile/v1/member/studio/route";
import { addDays, fromDateString, localDate } from "@/domain/dates";
import { hashPassword } from "@/server/auth/password";
import { appDb } from "@/server/db/client";
import { verifyStudioSignature } from "@/server/mobile/files";
import { createTwoGyms, type World } from "../support/fixtures";
import { callApi, device } from "../support/mobile-api";
import { asApp, disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** GymPilot Studio over the mobile API: who sees what, playing clips, and play records. */

const PASSWORD = "Studio-Pass-2027";
const TZ = "Asia/Kolkata";
let w: World;
const plans = { ticked: "", unticked: "" };
const clips: Record<string, string> = {};
const tokens: Record<string, string> = {};

type Catalog = { unlocked: boolean; until: string | null; planName: string | null; gymName: string; clips: { id: string; set: string; group: string; name: string; free: boolean; locked: boolean; thumbUrl: string }[] };

async function login(email: string, slug = "gym-a") {
  const l = await callApi<{ accessToken: string }>(loginRoute.POST, { body: { identifier: email, password: PASSWORD, device: device() } });
  return callApi<{ accessToken: string; gym: { studio?: boolean } }>(selectGymRoute.POST, { token: l.body.accessToken, body: { gymSlug: slug } });
}

const today = () => localDate(new Date(), TZ);
const db = () => getOwnerDb();

async function setMemberships(list: Array<{ planId: string; start: string; end: string; status?: "ACTIVE" | "FROZEN" | "CANCELLED" | "EXPIRED"; freeze?: [string, string] }>) {
  await db().membershipFreeze.deleteMany({ where: { gymId: w.gymA.id } });
  await db().membership.deleteMany({ where: { gymId: w.gymA.id } });
  for (const m of list) {
    const row = await db().membership.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, planId: m.planId, startDate: fromDateString(m.start), endDate: fromDateString(m.end), status: m.status ?? "ACTIVE", priceMinor: 100 } });
    if (m.freeze) await db().membershipFreeze.create({ data: { gymId: w.gymA.id, membershipId: row.id, startDate: fromDateString(m.freeze[0]), endDate: fromDateString(m.freeze[1]) } });
  }
}

const getStudio = (token = tokens.alice) => callApi<Catalog>(studioRoute.GET, { token });
const play = (clipId: string, token = tokens.alice) => callApi<{ url: string }>(playRoute.POST, { token, params: { clipId }, method: "POST" });

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100, featureStudio: true } });
  for (const g of [w.gymA, w.gymB]) {
    await db().gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await db().gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  plans.ticked = (await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "6-Month", type: "MONTHLY", priceMinor: 900000, durationDays: 180, includesStudio: true } })).id;
  plans.unticked = (await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 150000, durationDays: 30 } })).id;
  await db().gymStudioSettings.create({ data: { gymId: w.gymA.id, enabled: true } });
  const mk = async (key: string, set: "MEN" | "WOMEN", group: "CHEST" | "BACK", name: string, isFree: boolean, isHidden = false) => {
    clips[key] = (await db().studioClip.create({ data: { set, group, name, isFree, isHidden, position: isFree ? 0 : 1, durationMs: 6000, videoKey: `studio/videos/${key}.mp4`, thumbKey: `studio/thumbs/${key}.jpg` } })).id;
  };
  await mk("chestFree", "MEN", "CHEST", "Barbell Bench Press", true);
  await mk("chestLocked", "MEN", "CHEST", "Chest Dips", false);
  await mk("backFree", "MEN", "BACK", "Pull-up", true);
  await mk("backLocked", "WOMEN", "BACK", "Seated Row", false);
  await mk("hidden", "MEN", "BACK", "Old Clip", false, true);
  const hash = await hashPassword(PASSWORD);
  await db().user.updateMany({ data: { passwordHash: hash } });
  const u = await db().user.create({ data: { email: "alice@studio.test", name: "Alice", passwordHash: hash } });
  await db().memberAccount.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: u.id } });
  const ub = await db().user.create({ data: { email: "bob@studio.test", name: "Bob", passwordHash: hash } });
  await db().memberAccount.create({ data: { gymId: w.gymB.id, memberId: w.memberB.id, userId: ub.id } });
  tokens.alice = (await login("alice@studio.test")).body.accessToken;
  tokens.bob = (await login("bob@studio.test", "gym-b")).body.accessToken;
});

beforeEach(async () => {
  await db().platformPlan.updateMany({ where: { code: "TEST" }, data: { featureStudio: true } });
  await db().gymStudioSettings.updateMany({ where: { gymId: w.gymA.id }, data: { enabled: true } });
  await db().studioClip.updateMany({ where: { id: { not: clips.hidden } }, data: { isHidden: false } });
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("who has Studio", () => {
  it("unlocks everything for an active membership on a ticked plan", async () => {
    await setMemberships([{ planId: plans.ticked, start: addDays(today(), -10), end: addDays(today(), 170) }]);
    const res = await getStudio();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ unlocked: true, until: addDays(today(), 170), planName: "6-Month", gymName: "Gym A" });
    expect(res.body.clips.some((c) => c.locked)).toBe(false);
    expect(res.body.clips.map((c) => c.name)).toEqual(["Barbell Bench Press", "Chest Dips", "Pull-up", "Seated Row"]);
    expect(res.body.clips[0].thumbUrl).toBe(`/api/studio/thumbs/${clips.chestFree}`);
  });

  it("unlocks right away for a paid plan that starts later", async () => {
    await setMemberships([
      { planId: plans.unticked, start: addDays(today(), -10), end: addDays(today(), 20) },
      { planId: plans.ticked, start: addDays(today(), 21), end: addDays(today(), 200) },
    ]);
    expect((await getStudio()).body).toMatchObject({ unlocked: true, until: addDays(today(), 200) });
  });

  it("locks while frozen, with only free clips playable", async () => {
    await setMemberships([{ planId: plans.ticked, start: addDays(today(), -10), end: addDays(today(), 170), freeze: [addDays(today(), -1), addDays(today(), 5)] }]);
    const body = (await getStudio()).body;
    expect(body.unlocked).toBe(false);
    expect(body.clips.filter((c) => c.locked).map((c) => c.name)).toEqual(["Chest Dips", "Seated Row"]);
    expect(body.clips.filter((c) => c.free).map((c) => c.name)).toEqual(["Barbell Bench Press", "Pull-up"]);
  });

  it("locks for a plan that isn't ticked", async () => {
    await setMemberships([{ planId: plans.unticked, start: addDays(today(), -10), end: addDays(today(), 20) }]);
    expect((await getStudio()).body).toMatchObject({ unlocked: false, until: null, planName: null });
  });

  it("still unlocks on the membership's last day in the gym's timezone", async () => {
    await setMemberships([{ planId: plans.ticked, start: addDays(today(), -179), end: today() }]);
    expect((await getStudio()).body.unlocked).toBe(true);
    await setMemberships([{ planId: plans.ticked, start: addDays(today(), -180), end: addDays(today(), -1) }]);
    expect((await getStudio()).body.unlocked).toBe(false);
  });
});

describe("playing clips", () => {
  it("lets a locked member play free clips but not locked ones", async () => {
    await setMemberships([]);
    const ok = await play(clips.chestFree);
    expect(ok.status).toBe(201);
    const url = new URL(`https://x${ok.body.url}`);
    expect(url.pathname).toBe(`/api/mobile/v1/studio/clips/${clips.chestFree}/video`);
    expect(verifyStudioSignature(clips.chestFree, url.searchParams)).not.toBeNull();
    const no = await play(clips.chestLocked);
    expect(no.status).toBe(403);
    expect(no.body).toMatchObject({ error: { code: "studio_locked", message: "Included with longer plans at Gym A." } });
  });

  it("returns 404 for hidden or unknown clips", async () => {
    await setMemberships([{ planId: plans.ticked, start: addDays(today(), -10), end: addDays(today(), 170) }]);
    expect((await play(clips.hidden)).status).toBe(404);
    expect((await play("clip_does_not_exist_000")).status).toBe(404);
  });

  it("records each play for the member's gym only", async () => {
    await db().studioPlay.deleteMany({});
    await setMemberships([{ planId: plans.ticked, start: addDays(today(), -10), end: addDays(today(), 170) }]);
    await play(clips.chestLocked);
    await play(clips.backLocked);
    const rows = await db().studioPlay.findMany({ select: { gymId: true, memberId: true } });
    expect(rows).toEqual([{ gymId: w.gymA.id, memberId: w.memberA.id }, { gymId: w.gymA.id, memberId: w.memberA.id }]);
    expect(await asApp({ userId: w.users.ownerB.id, gymId: w.gymB.id }, (tx) => tx.studioPlay.count())).toBe(0);
  });
});

describe("when Studio isn't available", () => {
  it("hides it when the gym switched it off", async () => {
    await db().gymStudioSettings.updateMany({ where: { gymId: w.gymA.id }, data: { enabled: false } });
    expect((await getStudio()).status).toBe(402);
    expect((await play(clips.chestFree)).status).toBe(402);
    expect((await login("alice@studio.test")).body.gym.studio).toBe(false);
  });

  it("hides it when the GymPilot plan lacks it", async () => {
    await db().platformPlan.updateMany({ where: { code: "TEST" }, data: { featureStudio: false } });
    expect((await getStudio()).status).toBe(402);
  });

  it("hides it while the catalogue is empty", async () => {
    await db().studioClip.updateMany({ data: { isHidden: true } });
    expect((await login("alice@studio.test")).body.gym.studio).toBe(false);
    expect((await getStudio()).status).toBe(402);
  });

  it("shows it at select-gym when everything is in place", async () => {
    expect((await login("alice@studio.test")).body.gym.studio).toBe(true);
  });

  it("is off for a gym that never set it up", async () => {
    expect((await getStudio(tokens.bob)).status).toBe(402);
  });
});
