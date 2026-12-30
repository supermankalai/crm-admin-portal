import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, dayBounds, fromDateString, localDate } from "@/domain/dates";
import { ForbiddenError } from "@/server/errors";
import { exportLeaving, listLeaving, markLeavingContacted } from "@/server/services/analytics/leaving";
import { memberCrypto } from "@/server/services/members/shared";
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
