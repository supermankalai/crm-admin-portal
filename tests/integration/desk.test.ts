import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, dayBounds, fromDateString, localDate, monthBounds } from "@/domain/dates";
import { weekOfMonth } from "@/domain/desk";
import { getDashboard } from "@/server/services/dashboard";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);

let w: World;
let ownerA: TenantContext;
let deskA: TenantContext;
let trainerA: TenantContext;
let planId: string;
let locationA: string;
const ids: Record<string, string> = {};

async function addMember(key: string, firstName: string, lastName: string, extra: { prospect?: boolean } = {}) {
  const id = createId();
  const owner = getOwnerDb();
  const n = await owner.member.count({ where: { gymId: w.gymA.id } });
  await owner.member.create({ data: { id, gymId: w.gymA.id, memberNumber: 100 + n, firstName, lastName, checkInCode: `C${id.slice(0, 9).toUpperCase()}`, prospect: extra.prospect ?? false } });
  ids[key] = id;
  return id;
}

async function giveMembership(memberId: string, start: string, end: string) {
  await getOwnerDb().membership.create({ data: { id: createId(), gymId: w.gymA.id, memberId, planId, startDate: fromDateString(start), endDate: fromDateString(end), priceMinor: 180_000 } });
}

async function checkIn(gymId: string, memberId: string, locationId: string, at: Date) {
  await getOwnerDb().checkIn.create({ data: { gymId, memberId, locationId, method: "NAME_SEARCH", result: "ALLOWED", checkedInAt: at } });
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const owner = getOwnerDb();
  const test = await owner.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await owner.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await owner.gymSubscription.create({ data: { gymId: g.id, planId: test.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
    await owner.gymCounter.createMany({ data: [{ gymId: g.id, key: "member", value: 1 }, { gymId: g.id, key: "invoice", value: 0 }] });
  }
  const trainerUser = await owner.user.create({ data: { email: "trainer.desk@test.example", name: "Trainer A", passwordHash: "$argon2id$x" } });
  const trainerStaff = await owner.staffMember.create({ data: { gymId: w.gymA.id, userId: trainerUser.id, role: "TRAINER" } });
  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  trainerA = (await resolveTenant(u(trainerUser), "gym-a"))!;
  planId = (await owner.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 180_000, durationDays: 30 } })).id;
  locationA = (await owner.location.create({ data: { gymId: w.gymA.id, name: "Main" } })).id;
  const locationB = (await owner.location.create({ data: { gymId: w.gymB.id, name: "Main" } })).id;

  const t = today();
  const morning = dayBounds(t, TZ).start.getTime() + 6 * 3_600_000; // 06:00 gym time

  const priya = await addMember("priya", "Priya", "Raman");
  await giveMembership(priya, addDays(t, -28), addDays(t, 1)); // ends tomorrow
  await checkIn(w.gymA.id, priya, locationA, new Date(morning + 10 * 60_000));

  const arjun = await addMember("arjun", "Arjun", "Kumar");
  await giveMembership(arjun, addDays(t, -10), addDays(t, 80));
  await owner.invoice.create({
    data: { gymId: w.gymA.id, number: 1, memberId: arjun, currency: "INR", subtotalMinor: 150_000, taxMinor: 0, totalMinor: 150_000, issuedAt: new Date(), dueDate: fromDateString(addDays(t, -5)) },
  });
  await checkIn(w.gymA.id, arjun, locationA, new Date(morning + 20 * 60_000));
  await owner.trainerClient.create({ data: { gymId: w.gymA.id, trainerId: trainerStaff.id, memberId: arjun } });

  // Kiran's plan ends tomorrow but he already paid for the next one: nothing to offer at the door.
  const kiran = await addMember("kiran", "Kiran", "Das");
  await giveMembership(kiran, addDays(t, -28), addDays(t, 1));
  await giveMembership(kiran, addDays(t, 2), addDays(t, 31));
  await checkIn(w.gymA.id, kiran, locationA, new Date(morning + 5 * 60_000));

  // A busy timetable: 14 classes today from 05:00 to 18:00 gym time.
  const yoga = await owner.classType.create({ data: { gymId: w.gymA.id, name: "Yoga", color: "#22c55e", durationMinutes: 45, defaultCapacity: 10 } });
  const room = await owner.room.create({ data: { gymId: w.gymA.id, locationId: locationA, name: "Studio", capacity: 20 } });
  for (let h = 5; h <= 18; h++) {
    const startsAt = new Date(dayBounds(t, TZ).start.getTime() + h * 3_600_000);
    await owner.classSession.create({ data: { gymId: w.gymA.id, classTypeId: yoga.id, trainerId: ownerA.staffId!, roomId: room.id, startsAt, endsAt: new Date(startsAt.getTime() + 45 * 60_000), capacity: 10 } });
  }

  const sneha = await addMember("sneha", "Sneha", "Iyer", { prospect: true });
  await checkIn(w.gymA.id, sneha, locationA, new Date(morning + 30 * 60_000));

  const fathima = await addMember("fathima", "Fathima", "Begum");
  await giveMembership(fathima, addDays(t, -32), addDays(t, -2)); // expired two days ago, not renewed

  // Same weekday last week, for the "usual" line.
  await checkIn(w.gymA.id, arjun, locationA, new Date(morning - 7 * 86_400_000));
  // Another gym's check-in must never show.
  await checkIn(w.gymB.id, w.memberB.id, locationB, new Date(morning + 40 * 60_000));
  await owner.payment.create({ data: { gymId: w.gymA.id, memberId: arjun, amountMinor: 50_000, currency: "INR", method: "CASH", receivedAt: new Date(), recordedById: ownerA.staffId! } });
});

afterAll(disconnectAll);

describe("Desk data", () => {
  it("counts new members by week of this month and on the same days of last month", async () => {
    const owner = getOwnerDb();
    const t = today();
    const month = monthBounds(t, TZ);
    const prev = monthBounds(addDays(month.firstDay, -1), TZ);
    const prevSpanEnd = Math.min(prev.start.getTime() + (Date.now() - month.start.getTime()), month.start.getTime());
    // One joined a minute into last month (always within the same days); one on its last afternoon.
    const early = await addMember("joinedEarly", "Early", "Joiner");
    await owner.member.update({ where: { id: early }, data: { joinedAt: new Date(prev.start.getTime() + 60_000) } });
    const late = await addMember("joinedLate", "Late", "Joiner");
    const lateAt = new Date(month.start.getTime() - 12 * 3_600_000);
    await owner.member.update({ where: { id: late }, data: { joinedAt: lateAt } });

    const d = await getDashboard(ownerA);
    const expectedNow = await owner.member.count({ where: { gymId: w.gymA.id, deletedAt: null, prospect: false, joinedAt: { gte: month.start, lt: month.end } } });
    expect(d.newThisMonth).toBe(expectedNow);
    const daysInMonth = Number(localDate(new Date(month.end.getTime() - 1), TZ).slice(8, 10));
    expect(d.newByWeek).toHaveLength(Math.ceil(daysInMonth / 7));
    expect(d.newByWeek.reduce((a, b) => a + b, 0)).toBe(expectedNow);
    expect(d.newByWeek[weekOfMonth(t)]).toBeGreaterThanOrEqual(4);
    expect(d.newLastMonthSoFar).toBe(1 + (lateAt.getTime() < prevSpanEnd ? 1 : 0));

    await owner.member.deleteMany({ where: { id: { in: [early, late] } } });
  });

  it("lists today's arrivals newest first with one flag each", async () => {
    const d = await getDashboard(ownerA);
    expect(d.atTheDoor.map((r) => r.name)).toEqual(["Sneha Iyer", "Arjun Kumar", "Priya Raman", "Kiran Das"]);
    expect(d.atTheDoor.map((r) => r.flag)).toEqual(["trial", "overdue", "ending", null]);
    expect(d.atTheDoor.find((r) => r.name === "Priya Raman")).toMatchObject({ plan: "Monthly", daysLeft: 1, planDays: 30, amountDue: null });
    expect(d.atTheDoor.find((r) => r.name === "Arjun Kumar")).toMatchObject({ amountDue: 150_000 });
    expect(d.atTheDoor.find((r) => r.name === "Sneha Iyer")).toMatchObject({ plan: null, daysLeft: null, planDays: null });
  });

  it("gathers people to call: expired, overdue and ending soon", async () => {
    const d = await getDashboard(ownerA);
    const byName = Object.fromEntries(d.toCall.map((c) => [c.name, c]));
    expect(byName["Fathima Begum"]).toMatchObject({ reason: "expired", date: addDays(today(), -2) });
    expect(byName["Arjun Kumar"]).toMatchObject({ reason: "overdue", amountDue: 150_000 });
    expect(byName["Priya Raman"]).toMatchObject({ reason: "ending", date: addDays(today(), 1) });
    expect(d.toCall.map((c) => c.reason)).toEqual(["expired", "overdue", "ending"]);
    expect(byName["Kiran Das"]).toBeUndefined(); // already renewed
  });

  it("lists every class of a busy day, evening ones included", async () => {
    const d = await getDashboard(ownerA);
    expect(d.classesToday).toHaveLength(14);
    expect(d.classesToday.at(-1)!.startsAt.getTime()).toBe(dayBounds(today(), TZ).start.getTime() + 18 * 3_600_000);
  });

  it("counts check-ins by hour and by month for this gym only", async () => {
    const d = await getDashboard(ownerA);
    expect(d.hourlyRows).toEqual(expect.arrayContaining([{ day: today(), hour: 6, n: 4 }, { day: addDays(today(), -7), hour: 6, n: 1 }]));
    expect(d.visitsByMonth).toHaveLength(6);
    expect(d.visitsByMonth.at(-1)).toBeGreaterThanOrEqual(3);
    expect(d.nowHour).toBeGreaterThanOrEqual(0);
    expect(d.nowHour).toBeLessThan(24);
    expect(Array.isArray(d.classesToday)).toBe(true);
  });

  it("shows this month's money only to roles with financials", async () => {
    const owner = await getDashboard(ownerA);
    expect(owner.monthSoFar?.net).toBe(50_000);
    expect(owner.paymentsToday).toBe(1);
    const desk = await getDashboard(deskA);
    expect(desk.monthSoFar).toBeNull();
    expect(desk.paymentsToday).toBeNull();
  });

  it("shows trainers only their own clients, and never what they owe", async () => {
    const d = await getDashboard(trainerA);
    // Arjun is the trainer's client and owes money: he shows at the door, with no money on him.
    expect(d.atTheDoor.map((r) => r.name)).toEqual(["Arjun Kumar"]);
    expect(d.atTheDoor[0]).toMatchObject({ flag: null, amountDue: null });
    expect(d.toCall).toEqual([]);
  });
});
