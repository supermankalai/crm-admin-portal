import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, dayBounds, fromDateString, localDate } from "@/domain/dates";
import { ForbiddenError } from "@/server/errors";
import { enquiriesAnalytics } from "@/server/services/analytics/enquiries";
import { exportLeaving, listLeaving, markLeavingContacted } from "@/server/services/analytics/leaving";
import { membersAnalytics } from "@/server/services/analytics/members";
import { moneyAnalytics } from "@/server/services/analytics/money";
import { overviewAnalytics } from "@/server/services/analytics/overview";
import { visitsAnalytics } from "@/server/services/analytics/visits";
import { memberCrypto } from "@/server/services/members/shared";
import { revenueReport } from "@/server/services/reports";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);

let w: World;
let ownerA: TenantContext;
let deskA: TenantContext;
let planId: string;
let locationA: string;
const ids: Record<string, string> = {};

/** A member whose membership runs from `startIn` to `endIn` days from today. */
async function member(key: string, name: string, startIn: number, endIn: number, opts: { phone?: string } = {}) {
  const id = createId();
  const n = await getOwnerDb().member.count({ where: { gymId: w.gymA.id } });
  await getOwnerDb().member.create({
    data: { id, gymId: w.gymA.id, memberNumber: 400 + n, firstName: name, lastName: "Test", checkInCode: `L${id.slice(0, 9).toUpperCase()}`, phoneEnc: memberCrypto(w.gymA.id, id).enc("phone", opts.phone ?? null) },
  });
  const membershipId = createId();
  await getOwnerDb().membership.create({ data: { id: membershipId, gymId: w.gymA.id, memberId: id, planId, startDate: fromDateString(addDays(today(), startIn)), endDate: fromDateString(addDays(today(), endIn)), priceMinor: 150_000 } });
  ids[key] = id;
  return { id, membershipId };
}

/** `count` check-ins, one a day, starting `daysAgo` days ago and going back. */
async function visits(memberId: string, daysAgo: number, count: number) {
  for (let i = 0; i < count; i++) {
    const at = new Date(dayBounds(addDays(today(), -(daysAgo + i)), TZ).start.getTime() + 8 * 3_600_000);
    await getOwnerDb().checkIn.create({ data: { gymId: w.gymA.id, memberId, locationId: locationA, method: "NAME_SEARCH", result: "ALLOWED", checkedInAt: at } });
  }
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const owner = getOwnerDb();
  const test = await owner.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await owner.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await owner.gymSubscription.create({ data: { gymId: g.id, planId: test.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  planId = (await owner.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Quarterly", type: "QUARTERLY", priceMinor: 400_000, durationDays: 90 } })).id;
  locationA = (await owner.location.create({ data: { gymId: w.gymA.id, name: "Main" } })).id;
  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;

  // Karthik stopped coming 20 days ago and his plan ends in 10 days: high.
  const karthik = await member("karthik", "Karthik", -80, 10, { phone: "9876543210" });
  await visits(karthik.id, 20, 1);
  await visits(karthik.id, 35, 6);
  // Ravi has the same pattern but already bought his next membership: not listed.
  const ravi = await member("ravi", "Ravi", -80, 10);
  await visits(ravi.id, 20, 1);
  await getOwnerDb().membership.create({ data: { gymId: w.gymA.id, memberId: ravi.id, planId, startDate: fromDateString(addDays(today(), 11)), endDate: fromDateString(addDays(today(), 100)), priceMinor: 400_000 } });
  // Meena still comes, but half as often: medium.
  const meena = await member("meena", "Meena", -200, 90);
  await visits(meena.id, 1, 4);
  await visits(meena.id, 31, 10);
  // Ram comes regularly: not listed.
  const ram = await member("ram", "Ram", -80, 10);
  await visits(ram.id, 2, 8);
  await visits(ram.id, 31, 8);
  // Nina joined 5 days ago and hasn't come yet: not listed.
  await member("nina", "Nina", -5, 25);
  // Fred would be high, but his membership is frozen today: not listed.
  const fred = await member("fred", "Fred", -80, 10);
  await visits(fred.id, 25, 1);
  await getOwnerDb().membershipFreeze.create({ data: { gymId: w.gymA.id, membershipId: fred.membershipId, startDate: fromDateString(addDays(today(), -3)), endDate: fromDateString(addDays(today(), 10)), reason: "Travel" } });
});

afterAll(async () => {
  await disconnectAll();
});

describe("Likely to leave", () => {
  it("lists members who stopped coming or come half as often, high first", async () => {
    const r = await listLeaving(ownerA);
    expect(r.rows.map((x) => [x.name, x.level])).toEqual([
      ["Karthik Test", "high"],
      ["Meena Test", "medium"],
    ]);
    const k = r.rows[0];
    expect(k).toMatchObject({ endsInDays: 10, daysSinceVisit: 20, visitsNow: 1, visitsBefore: 6, plan: "Quarterly", contactedAt: null });
    expect(k.whatsappUrl).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
    expect(r.counts).toMatchObject({ all: 2, high: 1, medium: 1, toContact: 2 });
  });

  it("moves a contacted member to the end and records who did it", async () => {
    await markLeavingContacted(ownerA, ids.karthik, meta);
    const r = await listLeaving(ownerA);
    expect(r.rows.map((x) => x.name)).toEqual(["Meena Test", "Karthik Test"]);
    expect(r.rows[1].contactedAt).not.toBeNull();
    expect(r.counts.toContact).toBe(1);
    const audit = await getOwnerDb().auditLog.findFirst({ where: { gymId: w.gymA.id, action: "member.leaving_contacted" } });
    expect(audit?.entityId).toBe(ids.karthik);
  });

  it("exports the calling list", async () => {
    const r = await exportLeaving(ownerA, meta);
    expect(r.rows).toBe(2);
    expect(r.csv.replace(/^\uFEFF/, "").split(/\r?\n/)[0]).toBe("Member ID,Name,Phone,Plan,Ends,Last visit,Visits last 30 days,Visits 30 days before,Risk,Contacted");
  });

  it("is for owners and managers only", async () => {
    await expect(listLeaving(deskA)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(markLeavingContacted(deskA, ids.meena)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("Analytics pages", () => {
  it("Visits: how often members with a membership in use came", async () => {
    const r = await visitsAnalytics(ownerA, { from: addDays(today(), -29), to: today() });
    // Karthik, Ravi, Meena, Ram and Nina (Fred is frozen).
    expect(r.now).toMatchObject({ members: 5, came: 4, visits: 14, rare: 4 });
    expect(Object.fromEntries(r.now.buckets.map((b) => [b.key, b.n]))).toEqual({ none: 1, under1: 3, "1to2": 1, "2to3": 0, "3plus": 0 });
  });

  it("Members: active members each month, who they are and their plans", async () => {
    const r = await membersAnalytics(ownerA);
    expect(r.months).toHaveLength(12);
    expect(r.months.at(-1)!.active).toBe(6);
    expect(r.activeNow).toBe(6);
    expect(r.ages.find((a) => a.band === "Not given")?.n).toBe(6);
    expect(r.genders.find((g) => g.gender === "Not given")?.n).toBe(6);
    expect(r.plans[0]).toMatchObject({ name: "Quarterly", members: 6, share: 100 });
  });

  it("Money: renewals coming up in the next 30 days", async () => {
    const r = await moneyAnalytics(ownerA, { from: addDays(today(), -29), to: today() });
    // Karthik, Ram and Fred end in 10 days, Nina in 25; Ravi has renewed, Meena ends in 90.
    expect(r.renewals.count).toBe(4);
    expect(r.renewals.worthMinor).toBe(1_600_000);
    expect(r.renewals.windows.map((x) => x.count)).toEqual([0, 3, 1]);
  });

  it("Enquiries: the path from enquiry to member, by source, without Meta test leads", async () => {
    const lead = (data: Record<string, unknown>) =>
      getOwnerDb().lead.create({ data: { gymId: w.gymA.id, firstName: "L", phoneEnc: "v1", phoneBlindIndex: createId(), source: "WALK_IN", ...data } });
    await lead({ stage: "JOINED", joinedAt: new Date(), trialVisitedAt: new Date() });
    await lead({ source: "INSTAGRAM", stage: "LOST", lostReason: "PRICE" });
    await lead({ source: "INSTAGRAM", stage: "TRIAL_BOOKED", metaLeadId: "m1" });
    await lead({ source: "INSTAGRAM", metaLeadId: "m2", metaTest: true });
    const r = await enquiriesAnalytics(ownerA, { from: addDays(today(), -29), to: today() });
    expect(r.funnel.map((f) => f.n)).toEqual([3, 2, 1, 1]);
    expect(r.sources.map((s) => [s.label, s.enquiries, s.joined])).toEqual(
      expect.arrayContaining([
        ["Walk-in", 1, 1],
        ["Instagram", 1, 0],
        ["Meta lead ads", 1, 0],
      ])
    );
    expect(r.lost).toEqual([{ reason: "PRICE", label: "Price", n: 1 }]);
  });

  it("Overview: the numbers and what needs attention", async () => {
    const r = await overviewAnalytics(ownerA);
    expect(r.kpis.active.now).toBe(6);
    expect(r.insights.some((i) => i.page === "money" && i.title.startsWith("4 memberships end"))).toBe(true);
  });

  it("is for owners and managers only", async () => {
    await expect(overviewAnalytics(deskA)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(moneyAnalytics(deskA, { from: today(), to: today() })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("Review fixes", () => {
  it("revenue in the reused revenue report leaves out test payments", async () => {
    const before = await revenueReport(ownerA, { from: today(), to: today() });
    await getOwnerDb().payment.create({ data: { gymId: w.gymA.id, memberId: ids.ram, amountMinor: 99_900, currency: "INR", method: "ONLINE", receivedAt: new Date(), isTest: true } });
    const after = await revenueReport(ownerA, { from: today(), to: today() });
    expect(after.totals.netMinor).toBe(before.totals.netMinor);
  });

  it("a membership still marked frozen after its freeze ended counts as in use", async () => {
    const gita = await member("gita", "Gita", -80, 10);
    await getOwnerDb().membership.update({ where: { id: gita.membershipId }, data: { status: "FROZEN" } });
    await getOwnerDb().membershipFreeze.create({ data: { gymId: w.gymA.id, membershipId: gita.membershipId, startDate: fromDateString(addDays(today(), -60)), endDate: fromDateString(addDays(today(), -50)), reason: "Travel" } });
    await visits(gita.id, 20, 1);
    await visits(gita.id, 35, 6);
    const r = await listLeaving(ownerA);
    expect(r.rows.find((x) => x.memberId === gita.id)?.level).toBe("high");
  });

  it("a membership that ended days ago and may still be renewed is not yet counted in the renewal rate", async () => {
    const old = await member("old", "Old", -60, -3);
    void old;
    const r = await membersAnalytics(ownerA);
    const month = r.months.find((m) => m.f === `${addDays(today(), -3).slice(0, 8)}01`)!;
    expect(month.ended).toBe(0);
    expect(month.left).toBe(1);
  });

  it("test memberships are not members", async () => {
    const t = await member("tester", "Tester", -5, 25);
    await getOwnerDb().membership.update({ where: { id: t.membershipId }, data: { isTest: true } });
    const r = await membersAnalytics(ownerA);
    expect(r.activeNow).toBe(7); // the 6 from the start plus Gita; not Tester
  });
});

describe("Known gaps", () => {
  beforeAll(async () => {
    // Make room under the test plan's member limit: earlier tests are done with these two.
    await getOwnerDb().member.updateMany({ where: { id: { in: [ids.tester, ids.old] } }, data: { deletedAt: new Date() } });
  });

  it("a member back from a freeze in the last 30 days is not judged yet", async () => {
    const back = await member("back", "Back", -80, 10);
    await getOwnerDb().membershipFreeze.create({ data: { gymId: w.gymA.id, membershipId: back.membershipId, startDate: fromDateString(addDays(today(), -25)), endDate: fromDateString(addDays(today(), -5)), reason: "Travel" } });
    await visits(back.id, 26, 6);
    const r = await listLeaving(ownerA);
    expect(r.rows.find((x) => x.memberId === back.id)).toBeUndefined();
  });

  it("two punches on the same day count as one visit", async () => {
    const dup = await member("dup", "Dup", -200, 90);
    await visits(dup.id, 1, 8); // the last 30 days: 8 days, one punch each
    await visits(dup.id, 31, 8); // the 30 before: 8 days...
    await visits(dup.id, 31, 8); // ...with an entry and an exit punch each
    const r = await listLeaving(ownerA);
    expect(r.rows.find((x) => x.memberId === dup.id)).toBeUndefined();
  });

  it("a period shorter than a week is judged over the last 7 days", async () => {
    const r = await visitsAnalytics(ownerA, { from: today(), to: today() });
    expect(r.frequencyDays).toBe(7);
  });
});
