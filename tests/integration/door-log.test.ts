import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, dayBounds, fromDateString, localDate } from "@/domain/dates";
import { ForbiddenError, ValidationError } from "@/server/errors";
import { doorSummary, exportDoorLog, listDoorLog } from "@/server/services/door-log";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

const TZ = "Asia/Kolkata";
const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const today = () => localDate(new Date(), TZ);

let w: World;
let ownerA: TenantContext;
let deskA: TenantContext;
let trainerA: TenantContext;
let planId: string;
let mainA: string;
let annexA: string;
const ids: Record<string, string> = {};

async function addMember(key: string, firstName: string, lastName: string, gymId = w.gymA.id) {
  const id = createId();
  const owner = getOwnerDb();
  const n = await owner.member.count({ where: { gymId } });
  await owner.member.create({ data: { id, gymId, memberNumber: 100 + n, firstName, lastName, checkInCode: `C${id.slice(0, 9).toUpperCase()}` } });
  ids[key] = id;
  return id;
}

async function giveMembership(memberId: string, start: string, end: string, status: "ACTIVE" | "EXPIRED" = "ACTIVE") {
  const m = await getOwnerDb().membership.create({ data: { id: createId(), gymId: w.gymA.id, memberId, planId, startDate: fromDateString(start), endDate: fromDateString(end), priceMinor: 180_000, status } });
  return m.id;
}

type Punch = { memberId: string; at: Date; method?: "NAME_SEARCH" | "MEMBER_ID" | "QR" | "BIOMETRIC"; result?: "ALLOWED" | "DENIED_EXPIRED" | "DENIED_FROZEN" | "DENIED_NO_MEMBERSHIP"; locationId?: string; gymId?: string; by?: string };
async function punch(p: Punch) {
  const c = await getOwnerDb().checkIn.create({
    data: { gymId: p.gymId ?? w.gymA.id, memberId: p.memberId, locationId: p.locationId ?? mainA, method: p.method ?? "BIOMETRIC", result: p.result ?? "ALLOWED", checkedInAt: p.at, recordedById: p.by ?? null },
  });
  return c.id;
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const owner = getOwnerDb();
  const test = await owner.platformPlan.update({ where: { code: "TEST" }, data: { maxLocations: 3 } }); // a second branch
  for (const g of [w.gymA, w.gymB]) {
    await owner.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await owner.gymSubscription.create({ data: { gymId: g.id, planId: test.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
    await owner.gymCounter.createMany({ data: [{ gymId: g.id, key: "member", value: 1 }, { gymId: g.id, key: "invoice", value: 0 }] });
  }
  const trainerUser = await owner.user.create({ data: { email: "trainer.door@test.example", name: "Trainer A", passwordHash: "$argon2id$x" } });
  await owner.staffMember.create({ data: { gymId: w.gymA.id, userId: trainerUser.id, role: "TRAINER" } });
  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  trainerA = (await resolveTenant(u(trainerUser), "gym-a"))!;
  planId = (await owner.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 180_000, durationDays: 30 } })).id;
  mainA = (await owner.location.create({ data: { gymId: w.gymA.id, name: "Main" } })).id;
  annexA = (await owner.location.create({ data: { gymId: w.gymA.id, name: "Annex" } })).id;
  const mainB = (await owner.location.create({ data: { gymId: w.gymB.id, name: "Main" } })).id;

  const t = today();
  const at = (day: string, h: number, m = 0) => new Date(dayBounds(day, TZ).start.getTime() + h * 3_600_000 + m * 60_000);

  const priya = await addMember("priya", "Priya", "Raman");
  await giveMembership(priya, addDays(t, -28), addDays(t, 1)); // ends tomorrow
  ids.pPriya = await punch({ memberId: priya, at: at(t, 6, 10) });
  ids.pPriyaYesterday = await punch({ memberId: priya, at: at(addDays(t, -1), 18), method: "QR" });

  const arjun = await addMember("arjun", "Arjun", "Kumar");
  await giveMembership(arjun, addDays(t, -10), addDays(t, 80));
  await owner.invoice.create({ data: { gymId: w.gymA.id, number: 1, memberId: arjun, currency: "INR", subtotalMinor: 150_000, taxMinor: 0, totalMinor: 150_000, issuedAt: new Date(), dueDate: fromDateString(addDays(t, -5)) } });
  ids.pArjun = await punch({ memberId: arjun, at: at(t, 6, 20), method: "NAME_SEARCH", by: deskA.staffId! });

  const vignesh = await addMember("vignesh", "Vignesh", "Mani");
  await giveMembership(vignesh, addDays(t, -33), addDays(t, -3), "EXPIRED");
  ids.pVignesh = await punch({ memberId: vignesh, at: at(t, 7), result: "DENIED_EXPIRED" });

  const ravi = await addMember("ravi", "Ravi", "Bala");
  const raviPlan = await giveMembership(ravi, addDays(t, -40), addDays(t, 60));
  await owner.membershipFreeze.create({ data: { gymId: w.gymA.id, membershipId: raviPlan, startDate: fromDateString(addDays(t, -2)), endDate: fromDateString(addDays(t, 9)) } });
  ids.pRavi = await punch({ memberId: ravi, at: at(t, 7, 10), result: "DENIED_FROZEN" });

  const hari = await addMember("hari", "Hari", "Krishnan");
  ids.pHari = await punch({ memberId: hari, at: at(t, 7, 20), method: "QR", result: "DENIED_NO_MEMBERSHIP" });

  const lakshmi = await addMember("lakshmi", "Lakshmi", "Arun");
  await giveMembership(lakshmi, addDays(t, -5), addDays(t, 85));
  ids.pLakshmi = await punch({ memberId: lakshmi, at: at(t, 9), locationId: annexA });

  // Another gym's member, checked in today: never in gym A's log.
  const other = await addMember("other", "Other", "Gym", w.gymB.id);
  await punch({ memberId: other, at: at(t, 6, 30), gymId: w.gymB.id, locationId: mainB });
});

afterAll(async () => {
  await disconnectAll();
});

describe("the door log", () => {
  it("sums up the day: visits, who was let in, why others were turned away, the busiest hour", async () => {
    const s = await doorSummary(deskA, { from: today(), to: today() });
    expect(s).toEqual({
      visits: 6,
      allowed: 3,
      denied: 3,
      members: 3,
      byMethod: { biometric: 2, qr: 0, desk: 1 },
      byReason: { expired: 1, frozen: 1, none: 1 },
      busiest: { hour: 6, count: 2 },
    });
    expect((await doorSummary(deskA, { from: today(), to: today(), locationId: annexA })).visits).toBe(1);
  });

  it("lists today's check-ins newest first, gym A's only", async () => {
    const { rows, nextCursor } = await listDoorLog(deskA, { from: today(), to: today() }, { take: 50 });
    expect(rows.map((r) => r.id)).toEqual([ids.pLakshmi, ids.pHari, ids.pRavi, ids.pVignesh, ids.pArjun, ids.pPriya]);
    expect(nextCursor).toBeNull();
  });

  it("says what to do about each member now", async () => {
    const { rows } = await listDoorLog(ownerA, { from: today(), to: today() }, { take: 50 });
    const by = (id: string) => rows.find((r) => r.id === id)!;
    expect(by(ids.pPriya).note).toEqual({ text: "Ends tomorrow", tone: "warn", action: "renew" });
    expect(by(ids.pPriya).plan).toBe("Monthly");
    expect(by(ids.pArjun).note).toMatchObject({ text: expect.stringMatching(/^Owes ₹1,500/), action: "collect" });
    expect(by(ids.pArjun).how).toBe("Desk · by Desk A");
    expect(by(ids.pVignesh).note).toMatchObject({ text: expect.stringMatching(/^Ended /), action: "renew" });
    expect(by(ids.pVignesh).resultText).toBe("Expired");
    expect(by(ids.pRavi).note).toMatchObject({ text: expect.stringMatching(/^Frozen till /), action: null });
    expect(by(ids.pHari).note).toEqual({ text: "No membership", tone: "warn", action: "sell" });
    expect(by(ids.pLakshmi).location).toBe("Annex");
  });

  it("filters by result, by how they came in, by branch and by name", async () => {
    const f = { from: today(), to: today() };
    const idsOf = async (extra: object) => (await listDoorLog(deskA, { ...f, ...extra }, { take: 50 })).rows.map((r) => r.id);
    expect(await idsOf({ result: "out" })).toEqual([ids.pHari, ids.pRavi, ids.pVignesh]);
    expect(await idsOf({ result: "in" })).toEqual([ids.pLakshmi, ids.pArjun, ids.pPriya]);
    expect(await idsOf({ how: "desk" })).toEqual([ids.pArjun]);
    expect(await idsOf({ how: "qr" })).toEqual([ids.pHari]);
    expect(await idsOf({ locationId: annexA })).toEqual([ids.pLakshmi]);
    expect(await idsOf({ q: "vign" })).toEqual([ids.pVignesh]);
  });

  it("shows another day, and a range", async () => {
    const y = addDays(today(), -1);
    expect((await listDoorLog(deskA, { from: y, to: y }, { take: 50 })).rows.map((r) => r.id)).toEqual([ids.pPriyaYesterday]);
    expect((await listDoorLog(deskA, { from: y, to: today() }, { take: 50 })).rows).toHaveLength(7);
  });

  it("pages with a cursor without repeating or skipping anyone", async () => {
    const f = { from: addDays(today(), -1), to: today() };
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 5; i++) {
      const page = await listDoorLog(deskA, f, { take: 3, cursor });
      seen.push(...page.rows.map((r) => r.id));
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
  });

  it("is for staff who check members in: trainers are refused", async () => {
    await expect(listDoorLog(trainerA, { from: today(), to: today() }, { take: 10 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(doorSummary(trainerA, { from: today(), to: today() })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("exports the filtered log as CSV for the owner, not the front desk", async () => {
    const out = await exportDoorLog(ownerA, { from: today(), to: today(), result: "out" }, meta);
    expect(out.rows).toBe(3);
    const lines = out.csv.trim().split(/\r?\n/);
    expect(lines[0]).toBe("Date,Time,Member ID,Name,How,Result,Branch");
    expect(lines[1]).toContain("Hari Krishnan");
    expect(lines[1]).toContain("No membership");
    expect(out.filename).toBe(`gym-a-check-ins-${today()}.csv`);
    await expect(exportDoorLog(deskA, { from: today(), to: today() }, meta)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("the door log, for members between plans or gone", () => {
  // A day of its own, five days back, so the counts above stay as they are.
  const day = () => addDays(today(), -5);
  const at = (h: number) => new Date(dayBounds(day(), TZ).start.getTime() + h * 3_600_000);
  const p: Record<string, string> = {};

  beforeAll(async () => {
    const owner = getOwnerDb();
    const t = today();
    const sana = await addMember("sana", "Sana", "Iqbal");
    await giveMembership(sana, addDays(t, -40), addDays(t, -6), "EXPIRED");
    await giveMembership(sana, addDays(t, 2), addDays(t, 31)); // the renewal, already sold
    p.sana = await punch({ memberId: sana, at: at(8), result: "DENIED_EXPIRED" });

    const vel = await addMember("vel", "Vel", "Murugan");
    const given = await giveMembership(vel, addDays(t, -40), addDays(t, -7), "EXPIRED");
    await owner.membership.update({ where: { id: given }, data: { endReason: "TRANSFERRED" } });
    p.vel = await punch({ memberId: vel, at: at(9), result: "DENIED_EXPIRED" });

    const gopi = await addMember("gopi", "Gopi", "Nath");
    await giveMembership(gopi, addDays(t, -20), addDays(t, 20));
    p.gopi = await punch({ memberId: gopi, at: at(10) });
    await owner.member.update({ where: { id: gopi }, data: { deletedAt: new Date() } });
  });

  it("doesn't ask to renew a member whose next plan is already sold", async () => {
    const { rows } = await listDoorLog(ownerA, { from: day(), to: day() }, { take: 50 });
    const sana = rows.find((r) => r.id === p.sana)!;
    expect(sana.note).toMatchObject({ text: expect.stringMatching(/^Starts /), action: null });
    expect(sana.plan).toBe("Monthly");
  });

  it("says a plan was given away rather than ended", async () => {
    const { rows } = await listDoorLog(ownerA, { from: day(), to: day() }, { take: 50 });
    expect(rows.find((r) => r.id === p.vel)!.note).toMatchObject({ text: expect.stringMatching(/^Plan transferred /), action: "sell" });
  });

  it("leaves deleted members out of the totals as well as the list", async () => {
    const f = { from: day(), to: day() };
    const { rows } = await listDoorLog(ownerA, f, { take: 50 });
    expect(rows.map((r) => r.id)).toEqual([p.vel, p.sana]);
    const s = await doorSummary(ownerA, f);
    expect(s).toMatchObject({ visits: 2, allowed: 0, denied: 2, members: 0, busiest: null });
  });

  it("refuses an export too big to hold, rather than cutting it short", async () => {
    const owner = getOwnerDb();
    const far = addDays(today(), -60);
    const start = dayBounds(far, TZ).start.getTime();
    await owner.checkIn.createMany({
      data: Array.from({ length: 20_001 }, (_, i) => ({ gymId: w.gymA.id, memberId: ids.priya, locationId: mainA, method: "BIOMETRIC" as const, result: "ALLOWED" as const, checkedInAt: new Date(start + i * 1000) })),
    });
    try {
      await expect(exportDoorLog(ownerA, { from: far, to: far }, meta)).rejects.toBeInstanceOf(ValidationError);
    } finally {
      await owner.checkIn.deleteMany({ where: { gymId: w.gymA.id, checkedInAt: { gte: new Date(start), lt: new Date(start + 86_400_000) } } });
    }
  }, 60_000);
});
