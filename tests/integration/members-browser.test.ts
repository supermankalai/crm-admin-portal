import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, dayBounds, fromDateString, localDate } from "@/domain/dates";
import { NotFoundError } from "@/server/errors";
import { listMembers } from "@/server/services/members/list";
import { memberFilterCounts, membersOverview, memberVisitDays } from "@/server/services/members/overview";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);

let w: World;
let ownerA: TenantContext;
let trainerA: TenantContext;
let planId: string;
let locationA: string;
const ids: Record<string, string> = {};

async function addMember(key: string, firstName: string, lastName: string, prospect = false) {
  const id = createId();
  const n = await getOwnerDb().member.count({ where: { gymId: w.gymA.id } });
  await getOwnerDb().member.create({ data: { id, gymId: w.gymA.id, memberNumber: 100 + n, firstName, lastName, checkInCode: `C${id.slice(0, 9).toUpperCase()}`, prospect } });
  ids[key] = id;
  return id;
}

async function giveMembership(memberId: string, start: string, end: string, extra: { status?: "ACTIVE" | "FROZEN" } = {}) {
  const id = createId();
  await getOwnerDb().membership.create({ data: { id, gymId: w.gymA.id, memberId, planId, startDate: fromDateString(start), endDate: fromDateString(end), priceMinor: 180_000, status: extra.status ?? "ACTIVE" } });
  return id;
}

async function checkIn(memberId: string, at: Date, result: "ALLOWED" | "DENIED_EXPIRED" = "ALLOWED") {
  await getOwnerDb().checkIn.create({ data: { gymId: w.gymA.id, memberId, locationId: locationA, method: "NAME_SEARCH", result, checkedInAt: at } });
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
  const trainerUser = await owner.user.create({ data: { email: "trainer.members@test.example", name: "Trainer A", passwordHash: "$argon2id$x" } });
  const trainerStaff = await owner.staffMember.create({ data: { gymId: w.gymA.id, userId: trainerUser.id, role: "TRAINER" } });
  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  trainerA = (await resolveTenant(u(trainerUser), "gym-a"))!;
  planId = (await owner.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 180_000, durationDays: 30 } })).id;
  locationA = (await owner.location.create({ data: { gymId: w.gymA.id, name: "Main" } })).id;

  const t = today();
  // gym-a already has one member from the fixtures (no membership).
  await giveMembership(await addMember("priya", "Priya", "Raman"), addDays(t, -27), addDays(t, 2)); // 3 days left
  const kiran = await addMember("kiran", "Kiran", "Das"); // 2 days left, next one already paid
  await giveMembership(kiran, addDays(t, -28), addDays(t, 1));
  await giveMembership(kiran, addDays(t, 2), addDays(t, 31));
  await giveMembership(await addMember("meena", "Meena", "Sundaram"), addDays(t, -10), addDays(t, 19)); // 20 days left
  await giveMembership(await addMember("fathima", "Fathima", "Begum"), addDays(t, -40), addDays(t, -10)); // expired
  const divya = await addMember("divya", "Divya", "Menon");
  const frozen = await giveMembership(divya, addDays(t, -5), addDays(t, 25), { status: "FROZEN" });
  await owner.membershipFreeze.create({ data: { gymId: w.gymA.id, membershipId: frozen, startDate: fromDateString(addDays(t, -1)), endDate: fromDateString(addDays(t, 6)) } });
  await addMember("noplan", "Nila", "Ravi");
  await addMember("sneha", "Sneha", "Iyer", true); // trial visitor
  const arjun = await addMember("arjun", "Arjun", "Kumar"); // the trainer's client, 5 days left
  await giveMembership(arjun, addDays(t, -25), addDays(t, 4));
  await owner.trainerClient.create({ data: { gymId: w.gymA.id, trainerId: trainerStaff.id, memberId: arjun } });

  const start = dayBounds(t, TZ).start.getTime();
  await checkIn(ids.meena, new Date(start + 6.5 * 3_600_000)); // today 06:30
  await checkIn(ids.meena, new Date(start - 3 * 86_400_000 + 18 * 3_600_000 + 10 * 60_000)); // 3 days ago 18:10
  await checkIn(ids.meena, new Date(start - 86_400_000 + 7 * 3_600_000), "DENIED_EXPIRED"); // denied: not a visit
  await checkIn(ids.meena, new Date(start - 200 * 86_400_000)); // too old for the calendar

  // Priya still owes ₹1,000 of ₹1,800; Meena's invoice is paid; a test invoice doesn't count.
  const invoice = (memberId: string, number: number, paid: number, extra: { status?: "OPEN" | "PAID"; isTest?: boolean } = {}) =>
    owner.invoice.create({
      data: { gymId: w.gymA.id, number, memberId, status: extra.status ?? "OPEN", currency: "INR", subtotalMinor: 180_000, taxMinor: 0, totalMinor: 180_000, amountPaidMinor: paid, issuedAt: new Date(), dueDate: fromDateString(t), isTest: extra.isTest ?? false },
    });
  await invoice(ids.priya, 1, 80_000);
  await invoice(ids.meena, 2, 180_000, { status: "PAID" });
  await invoice(ids.fathima, 3, 0, { isTest: true });
  // A ₹0 invoice left open owes nothing; a trial visitor's unpaid invoice does count.
  await owner.invoice.create({
    data: { gymId: w.gymA.id, number: 4, memberId: ids.kiran, status: "OPEN", currency: "INR", subtotalMinor: 0, taxMinor: 0, totalMinor: 0, amountPaidMinor: 0, issuedAt: new Date(), dueDate: fromDateString(t) },
  });
  await invoice(ids.sneha, 5, 0);
});

afterAll(disconnectAll);

describe("members list for the split view", () => {
  it("finds members ending within a week who haven't renewed", async () => {
    const r = await listMembers(ownerA, { status: "ending", sort: "name" });
    expect(r.rows.map((m) => m.name)).toEqual(["Arjun Kumar", "Priya Raman"]);
  });

  it("marks renewed members and keeps the membership dates on each row", async () => {
    const r = await listMembers(ownerA, { q: "Kiran" });
    expect(r.rows[0]).toMatchObject({ renewed: true, prospect: false, endDate: addDays(today(), 1), startDate: addDays(today(), -28) });
    const p = await listMembers(ownerA, { q: "Priya" });
    expect(p.rows[0]).toMatchObject({ renewed: false });
    const s = await listMembers(ownerA, { status: "trial" });
    expect(s.rows[0]).toMatchObject({ name: "Sneha Iyer", prospect: true });
  });

  it("counts each filter chip exactly as the list shows it", async () => {
    const c = await memberFilterCounts(ownerA);
    expect(c).toEqual({ all: 8, active: 4, ending: 2, expired: 1, frozen: 1, none: 2, trial: 1, nofinger: null, dues: 2 });
    for (const key of ["active", "ending", "expired", "frozen", "none", "trial", "dues"] as const) {
      expect((await listMembers(ownerA, { status: key })).total, key).toBe(c[key]);
    }
    expect((await listMembers(ownerA, {})).total).toBe(c.all);
  });

  it("shows a trainer only their own clients", async () => {
    expect(await memberFilterCounts(trainerA)).toEqual({ all: 1, active: 1, ending: 1, expired: 0, frozen: 0, none: 0, trial: 0, nofinger: null, dues: null });
    const o = await membersOverview(trainerA);
    expect(o.ending.map((e) => e.name)).toEqual(["Arjun Kumar"]);
    expect(o.joined.map((j) => j.name)).toEqual(["Arjun Kumar"]);
  });
});

describe("what members owe", () => {
  it("lists members with an open invoice under Has dues, with the amount on each row", async () => {
    const r = await listMembers(ownerA, { status: "dues" });
    expect(r.rows.map((m) => [m.name, m.pendingMinor]).sort()).toEqual([
      ["Priya Raman", 100_000],
      ["Sneha Iyer", 180_000],
    ]);
    const all = await listMembers(ownerA, {});
    expect(all.rows.find((m) => m.id === ids.meena)?.pendingMinor).toBe(0);
  });

  it("shows no amounts to staff who can't see payments, and ignores Has dues for them", async () => {
    const r = await listMembers(trainerA, { status: "dues" });
    expect(r.rows.map((m) => [m.name, m.pendingMinor])).toEqual([["Arjun Kumar", null]]);
  });
});

describe("members overview", () => {
  it("lists who to renew this week, soonest first, and recent joiners", async () => {
    const o = await membersOverview(ownerA);
    expect(o.ending.map((e) => [e.name, e.daysLeft, e.planName])).toEqual([
      ["Priya Raman", 3, "Monthly"],
      ["Arjun Kumar", 5, "Monthly"],
    ]);
    expect(o.joined).toHaveLength(5);
    expect(o.joined.map((j) => j.name)).not.toContain("Sneha Iyer");
    expect(o.joined[0].name).toBe("Arjun Kumar");
  });
});

describe("member visit days", () => {
  it("returns local visit dates and arrival hours from the last 26 weeks", async () => {
    const v = await memberVisitDays(ownerA, ids.meena);
    expect(v.days).toEqual([addDays(today(), -3), today()]);
    expect([...v.hours].sort((a, b) => a - b)).toEqual([6, 18]);
  });

  it("refuses a member the trainer can't see", async () => {
    await expect(memberVisitDays(trainerA, ids.meena)).rejects.toBeInstanceOf(NotFoundError);
    await expect(memberVisitDays(trainerA, ids.arjun)).resolves.toEqual({ days: [], hours: [] });
  });
});
