import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { staffCheckInsResponseSchema, staffDashboardResponseSchema } from "@fitcrm/shared/api/schemas";
import * as loginRoute from "@/app/api/mobile/v1/auth/login/route";
import * as selectGymRoute from "@/app/api/mobile/v1/auth/select-gym/route";
import * as checkInsRoute from "@/app/api/mobile/v1/staff/check-ins/route";
import * as dashboardRoute from "@/app/api/mobile/v1/staff/dashboard/route";
import { addDays, dayBounds, fromDateString, localDate } from "@/domain/dates";
import { hashPassword } from "@/server/auth/password";
import { appDb } from "@/server/db/client";
import { createTwoGyms, type World } from "../support/fixtures";
import { callApi, device } from "../support/mobile-api";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** The staff app's At the door card and Check-ins log: same data as the web. */

const PASSWORD = "Door-Log-2027";
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
const db = () => getOwnerDb();
let w: World;
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};

async function token(email: string) {
  const login = await callApi<{ accessToken: string }>(loginRoute.POST, { body: { identifier: email, password: PASSWORD, device: device() } });
  const scoped = await callApi<{ accessToken: string }>(selectGymRoute.POST, { token: login.body.accessToken, body: { gymSlug: "gym-a" } });
  if (scoped.status !== 200) throw new Error(`select-gym ${scoped.status} ${JSON.stringify(scoped.body)}`);
  return scoped.body.accessToken;
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  const trainer = await db().user.create({ data: { email: "trainer.door@test.example", name: "Trainer A", passwordHash: "x" } });
  await db().staffMember.create({ data: { gymId: w.gymA.id, userId: trainer.id, role: "TRAINER" } });
  await db().user.updateMany({ data: { passwordHash: await hashPassword(PASSWORD) } });
  const monthly = await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 250000, durationDays: 30 } });
  const loc = await db().location.create({ data: { gymId: w.gymA.id, name: "Main" } });

  const t = today();
  const at = (day: string, h: number, m = 0) => new Date(dayBounds(day, TZ).start.getTime() + h * 3_600_000 + m * 60_000);
  const member = async (first: string, n: number) => {
    const id = createId();
    await db().member.create({ data: { id, gymId: w.gymA.id, memberNumber: 200 + n, firstName: first, lastName: "Test", checkInCode: `D${id.slice(0, 9).toUpperCase()}` } });
    return id;
  };
  ids.priya = await member("Priya", 1);
  await db().membership.create({ data: { gymId: w.gymA.id, memberId: ids.priya, planId: monthly.id, startDate: fromDateString(addDays(t, -28)), endDate: fromDateString(addDays(t, 1)), priceMinor: 250000 } });
  ids.hari = await member("Hari", 2);
  // 35 punches today (Priya let in, Hari turned away), one yesterday.
  for (let i = 0; i < 35; i++) {
    const allowed = i % 5 !== 0;
    await db().checkIn.create({ data: { gymId: w.gymA.id, memberId: allowed ? ids.priya : ids.hari, locationId: loc.id, method: "BIOMETRIC", result: allowed ? "ALLOWED" : "DENIED_NO_MEMBERSHIP", checkedInAt: at(t, 5, i) } });
  }
  await db().checkIn.create({ data: { gymId: w.gymA.id, memberId: ids.priya, locationId: loc.id, method: "QR", result: "ALLOWED", checkedInAt: at(addDays(t, -1), 18) } });

  tokens.desk = await token(w.users.deskA.email);
  tokens.trainer = await token("trainer.door@test.example");
}, 60_000);

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("At the door and Check-ins on the phone", () => {
  it("puts today's latest arrivals on the Dashboard, one per member, with what to say", async () => {
    const r = await callApi(dashboardRoute.GET, { token: tokens.desk });
    expect(r.status).toBe(200);
    const d = staffDashboardResponseSchema.parse(r.body);
    expect(d.atTheDoor).toEqual([{ memberId: ids.priya, name: "Priya Test", at: expect.any(String), note: { text: "Ends tomorrow", tone: "warn" } }]);
  });

  it("lists a day's check-ins newest first, 30 at a time, with the day's totals", async () => {
    const first = staffCheckInsResponseSchema.parse((await callApi(checkInsRoute.GET, { token: tokens.desk })).body);
    expect(first.date).toBe(today());
    expect(first.summary).toEqual({ visits: 35, allowed: 28, denied: 7 });
    expect(first.items).toHaveLength(30);
    expect(first.items[0].at > first.items[1].at).toBe(true);
    expect(first.items.find((i) => !i.allowed)).toMatchObject({ result: "No membership", how: "Fingerprint", member: { name: "Hari Test" }, note: { text: "No membership", tone: "warn" } });
    const second = staffCheckInsResponseSchema.parse((await callApi(checkInsRoute.GET, { token: tokens.desk, query: { cursor: first.nextCursor! } })).body);
    expect(second.items).toHaveLength(5);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map((i) => i.id)).size).toBe(35);
  });

  it("filters to the turned-away and goes back a day", async () => {
    const out = staffCheckInsResponseSchema.parse((await callApi(checkInsRoute.GET, { token: tokens.desk, query: { result: "out" } })).body);
    expect(out.items).toHaveLength(7);
    expect(out.items.every((i) => !i.allowed)).toBe(true);
    const y = staffCheckInsResponseSchema.parse((await callApi(checkInsRoute.GET, { token: tokens.desk, query: { date: addDays(today(), -1) } })).body);
    expect(y.items.map((i) => i.how)).toEqual(["QR code"]);
    const future = staffCheckInsResponseSchema.parse((await callApi(checkInsRoute.GET, { token: tokens.desk, query: { date: addDays(today(), 3) } })).body);
    expect(future.date).toBe(today());
  });

  it("is not for trainers: no At the door card, and the log is refused", async () => {
    const d = staffDashboardResponseSchema.parse((await callApi(dashboardRoute.GET, { token: tokens.trainer })).body);
    expect(d.atTheDoor).toBeNull();
    expect((await callApi(checkInsRoute.GET, { token: tokens.trainer })).status).toBe(403);
  });
});
