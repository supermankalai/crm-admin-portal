import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { staffLeadCreatedSchema, staffMembersResponseSchema } from "@fitcrm/shared/api/schemas";
import * as loginRoute from "@/app/api/mobile/v1/auth/login/route";
import * as selectGymRoute from "@/app/api/mobile/v1/auth/select-gym/route";
import * as leadsRoute from "@/app/api/mobile/v1/staff/leads/route";
import * as membersRoute from "@/app/api/mobile/v1/staff/members/route";
import { addDays, fromDateString, localDate } from "@/domain/dates";
import { hashPassword } from "@/server/auth/password";
import { phoneBlindIndex } from "@/server/crypto";
import { appDb } from "@/server/db/client";
import { createTwoGyms, type World } from "../support/fixtures";
import { callApi, device } from "../support/mobile-api";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** What the phone's Quick actions need from the server: Add enquiry, and members whose plan ends this week. */

const PASSWORD = "Quick-Pass-2026";
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
const db = () => getOwnerDb();
let w: World;
const tokens: Record<string, string> = {};

async function token(email: string) {
  const login = await callApi<{ accessToken: string }>(loginRoute.POST, { body: { identifier: email, password: PASSWORD, device: device() } });
  const scoped = await callApi<{ accessToken: string }>(selectGymRoute.POST, { token: login.body.accessToken, body: { gymSlug: "gym-a" } });
  if (scoped.status !== 200) throw new Error(`select-gym ${scoped.status} ${JSON.stringify(scoped.body)}`);
  return scoped.body.accessToken;
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.findUniqueOrThrow({ where: { code: "TEST" } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  await db().user.updateMany({ data: { passwordHash: await hashPassword(PASSWORD) } });
  tokens.desk = await token(w.users.deskA.email);
}, 60_000);

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("Add enquiry from the phone", () => {
  const body = { firstName: "Ravi", lastName: "Kumar", phone: "98888 22222", source: "WALK_IN", goal: "WEIGHT_LOSS", note: "Wants mornings", whatsappAgreed: true };

  it("saves a new enquiry for the person who added it, with their WhatsApp agreement", async () => {
    const r = await callApi(leadsRoute.POST, { token: tokens.desk, body });
    expect(r.status).toBe(201);
    const created = staffLeadCreatedSchema.parse(r.body);
    expect(created.existing).toBe(false);
    const lead = await db().lead.findUniqueOrThrow({ where: { id: created.leadId } });
    expect(lead).toMatchObject({ gymId: w.gymA.id, firstName: "Ravi", lastName: "Kumar", source: "WALK_IN", goal: "WEIGHT_LOSS", stage: "NEW", assignedToStaffId: w.staff.deskA.id, createdById: w.staff.deskA.id });
    expect(lead.whatsappUpdatesAt).not.toBeNull();
  });

  it("the same number again goes on the open enquiry instead of making a second one", async () => {
    const r = await callApi(leadsRoute.POST, { token: tokens.desk, body: { ...body, firstName: "Ravi K", whatsappAgreed: false } });
    expect(r.status).toBe(201);
    expect(staffLeadCreatedSchema.parse(r.body).existing).toBe(true);
    const bi = phoneBlindIndex(w.gymA.id, "+919888822222")!;
    expect(await db().lead.count({ where: { gymId: w.gymA.id, phoneBlindIndex: bi } })).toBe(1);
  });

  it("asks for a name and a phone number", async () => {
    const r = await callApi<{ error: { fieldErrors?: Record<string, string[]> } }>(leadsRoute.POST, { token: tokens.desk, body: { ...body, firstName: " ", phone: "" } });
    expect(r.status).toBe(422);
    expect(Object.keys(r.body.error.fieldErrors ?? {})).toEqual(expect.arrayContaining(["firstName", "phone"]));
  });

  it("only takes the sources the phone form offers (a referral needs the member, which the web form asks for)", async () => {
    const r = await callApi(leadsRoute.POST, { token: tokens.desk, body: { ...body, phone: "98888 33333", source: "REFERRAL" } });
    expect(r.status).toBe(422);
  });
});

describe("members whose plan ends this week", () => {
  it("the ending filter lists only active plans that end within 7 days with nothing after them", async () => {
    const plan = await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 100000, durationDays: 30 } });
    const mk = async (first: string, endIn: number) => {
      const m = await db().member.create({ data: { gymId: w.gymA.id, memberNumber: 900 + endIn, firstName: first, lastName: "Q", checkInCode: `QUICK${endIn}`.padEnd(10, "0") } });
      await db().membership.create({ data: { gymId: w.gymA.id, memberId: m.id, planId: plan.id, startDate: fromDateString(addDays(today(), -20)), endDate: fromDateString(addDays(today(), endIn)), priceMinor: 100000 } });
      return m.id;
    };
    const soon = await mk("Soon", 3);
    await mk("Later", 40);

    const r = await callApi(membersRoute.GET, { token: tokens.desk, query: { status: "ending" } });
    expect(r.status).toBe(200);
    const list = staffMembersResponseSchema.parse(r.body);
    expect(list.items.map((m) => m.id)).toEqual([soon]);
    expect(list.items[0].status).toBe("active");
  });
});
