import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, fromDateString, localDate } from "@/domain/dates";
import { FeatureNotInPlanError, ForbiddenError, NotFoundError } from "@/server/errors";
import { getStudioSettings, setPlanIncludesStudio, setStudioEnabled } from "@/server/services/studio/settings";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** The owner's Studio page: who may use it, the first-enable ticks, and this month's numbers. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
let w: World;
let ownerA: TenantContext;
let managerA: TenantContext;
let deskA: TenantContext;
const plans: Record<string, string> = {};
const clips: string[] = [];
const db = () => getOwnerDb();

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const p = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db().gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await db().gymSubscription.create({ data: { gymId: g.id, planId: p.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  const manager = await db().user.create({ data: { email: "manager.a@test.example", name: "Manager A", passwordHash: "$argon2id$placeholder" } });
  await db().staffMember.create({ data: { gymId: w.gymA.id, userId: manager.id, role: "MANAGER" } });
  const mkPlan = async (key: string, durationDays: number, extra: object = {}) => {
    plans[key] = (await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: key, type: "MONTHLY", priceMinor: 100000, durationDays, ...extra } })).id;
  };
  await mkPlan("Monthly", 30);
  await mkPlan("6-Month", 180);
  await mkPlan("Yearly", 365);
  await mkPlan("Old yearly", 365, { isActive: false });
  plans.gymB = (await db().membershipPlan.create({ data: { gymId: w.gymB.id, name: "B plan", type: "MONTHLY", priceMinor: 100000, durationDays: 180 } })).id;
  for (let i = 0; i < 7; i++) clips.push((await db().studioClip.create({ data: { set: "MEN", group: "CHEST", name: `Clip ${i}`, position: i, durationMs: 6000, videoKey: `v${i}`, thumbKey: `t${i}` } })).id);
  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  managerA = (await resolveTenant(u(manager), "gym-a"))!;
});

beforeEach(() => {
  ownerA.plan!.features.studio = true;
});

afterAll(disconnectAll);

describe("who may manage Studio", () => {
  it("refuses front desk and allows managers", async () => {
    await expect(getStudioSettings(deskA)).rejects.toThrow(ForbiddenError);
    await expect(setStudioEnabled(deskA, true, meta)).rejects.toThrow(ForbiddenError);
    await expect(getStudioSettings(managerA)).resolves.toMatchObject({ enabled: false, clipCount: 7 });
  });

  it("refuses when the GymPilot plan lacks Studio", async () => {
    ownerA.plan!.features.studio = false;
    await expect(getStudioSettings(ownerA)).rejects.toThrow(FeatureNotInPlanError);
    await expect(setStudioEnabled(ownerA, true, meta)).rejects.toThrow(FeatureNotInPlanError);
  });
});

describe("switching Studio on and ticking plans", () => {
  it("ticks active plans of 180 days or more the first time only", async () => {
    await setStudioEnabled(ownerA, true, meta);
    const s = await getStudioSettings(ownerA);
    expect(s.enabled).toBe(true);
    expect(Object.fromEntries(s.plans.map((p) => [p.name, p.includesStudio]))).toEqual({ Monthly: false, "6-Month": true, Yearly: true, "Old yearly": false });
    await setPlanIncludesStudio(ownerA, plans["6-Month"], false, meta);
    await setStudioEnabled(ownerA, false, meta);
    await setStudioEnabled(ownerA, true, meta);
    expect((await getStudioSettings(ownerA)).plans.find((p) => p.name === "6-Month")?.includesStudio).toBe(false);
    await setPlanIncludesStudio(ownerA, plans["6-Month"], true, meta);
  });

  it("can't tick another gym's plan", async () => {
    await expect(setPlanIncludesStudio(ownerA, plans.gymB, true, meta)).rejects.toThrow(NotFoundError);
  });

  it("writes an audit entry", async () => {
    const actions = (await db().auditLog.findMany({ where: { gymId: w.gymA.id, action: { startsWith: "studio." } }, select: { action: true } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["studio.enabled", "studio.disabled", "studio.plan_ticked"]));
  });
});

describe("this month's numbers", () => {
  it("counts a member with two unlocking memberships once", async () => {
    const today = localDate(new Date(), TZ);
    for (const [start, end] of [[addDays(today, -10), addDays(today, 20)], [addDays(today, 21), addDays(today, 200)]]) {
      await db().membership.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, planId: plans.Yearly, startDate: fromDateString(start), endDate: fromDateString(end), priceMinor: 100 } });
    }
    const other = await db().member.create({ data: { id: createId(), gymId: w.gymA.id, memberNumber: 9, firstName: "M", lastName: "Monthly", checkInCode: "AAAA999999" } });
    await db().membership.create({ data: { gymId: w.gymA.id, memberId: other.id, planId: plans.Monthly, startDate: fromDateString(addDays(today, -1)), endDate: fromDateString(addDays(today, 29)), priceMinor: 100 } });
    expect((await getStudioSettings(ownerA)).stats.membersWithStudio).toBe(1);
  });

  it("uses the gym's month and caps the top list at 5", async () => {
    // 2027-01-31T19:00Z is 00:30 on 1 Feb in Kolkata.
    const now = new Date("2027-02-10T06:00:00Z");
    const rows = [
      ...Array.from({ length: 3 }, () => ({ clipId: clips[0], playedAt: new Date("2027-01-31T19:00:00Z") })),
      ...Array.from({ length: 2 }, () => ({ clipId: clips[1], playedAt: new Date("2027-02-05T10:00:00Z") })),
      ...clips.slice(2).map((clipId) => ({ clipId, playedAt: new Date("2027-02-06T10:00:00Z") })),
      { clipId: clips[6], playedAt: new Date("2027-01-31T18:00:00Z") }, // 23:30 on 31 Jan in Kolkata
    ];
    await db().studioPlay.createMany({ data: rows.map((r) => ({ ...r, gymId: w.gymA.id, memberId: w.memberA.id })) });
    await db().studioPlay.create({ data: { gymId: w.gymB.id, memberId: w.memberB.id, clipId: clips[0], playedAt: new Date("2027-02-05T10:00:00Z") } });
    const s = (await getStudioSettings(ownerA, now)).stats;
    expect(s.playsThisMonth).toBe(10);
    expect(s.top).toHaveLength(5);
    expect(s.top.slice(0, 2).map((t) => [t.name, t.plays])).toEqual([["Clip 0", 3], ["Clip 1", 2]]);
  });
});
