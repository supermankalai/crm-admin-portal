import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  freezeApprovedResponseSchema,
  guestPassSentSchema,
  memberFreezeInfoSchema,
  memberHomeSummaryResponseSchema,
  memberReferralsSchema,
  pendingFreezeRequestSchema,
  staffAlertsResponseSchema,
  staffFollowUpsResponseSchema,
} from "@fitcrm/shared/api/schemas";
import * as loginRoute from "@/app/api/mobile/v1/auth/login/route";
import * as selectGymRoute from "@/app/api/mobile/v1/auth/select-gym/route";
import * as freezeRoute from "@/app/api/mobile/v1/member/freeze/route";
import * as freezeRequestsRoute from "@/app/api/mobile/v1/member/freeze/requests/route";
import * as freezeCancelRoute from "@/app/api/mobile/v1/member/freeze/requests/[requestId]/cancel/route";
import * as guestPassRoute from "@/app/api/mobile/v1/member/guest-passes/route";
import * as homeSummaryRoute from "@/app/api/mobile/v1/member/home/summary/route";
import * as referralsRoute from "@/app/api/mobile/v1/member/referrals/route";
import * as alertsRoute from "@/app/api/mobile/v1/staff/alerts/route";
import * as approveRoute from "@/app/api/mobile/v1/staff/freeze-requests/[requestId]/approve/route";
import * as declineRoute from "@/app/api/mobile/v1/staff/freeze-requests/[requestId]/decline/route";
import * as followUpsRoute from "@/app/api/mobile/v1/staff/follow-ups/route";
import { addDays, fromDateString, localDate } from "@/domain/dates";
import { hashPassword } from "@/server/auth/password";
import { appDb } from "@/server/db/client";
import { createTwoGyms, type World } from "../support/fixtures";
import { callApi, device } from "../support/mobile-api";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Freeze requests and guest passes over the mobile API: what the member app and the staff app see and send. */

const PASSWORD = "Guest-Pass-2026";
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
  const plan = await db().platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100 } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ, joinFormEnabled: true, guestPassEnabled: true, guestPassesPerMonth: 2, referralRewardDays: 15 } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  await db().gymCounter.createMany({ data: [{ gymId: w.gymA.id, key: "member", value: 1 }, { gymId: w.gymA.id, key: "invoice", value: 0 }] });
  const hash = await hashPassword(PASSWORD);
  await db().user.updateMany({ data: { passwordHash: hash } });
  const quarterly = await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Quarterly", type: "QUARTERLY", priceMinor: 300000, durationDays: 90, allowFreeze: true, maxFreezeDays: 30 } });
  await db().membership.create({
    data: { gymId: w.gymA.id, memberId: w.memberA.id, planId: quarterly.id, startDate: fromDateString(addDays(today(), -10)), endDate: fromDateString(addDays(today(), 80)), priceMinor: 300000 },
  });
  const alice = await db().user.create({ data: { email: "alice@gfapi.test", name: "Alice", passwordHash: hash } });
  await db().memberAccount.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: alice.id } });
  tokens.member = await token("alice@gfapi.test");
  tokens.owner = await token(w.users.ownerA.email);
  tokens.desk = await token(w.users.deskA.email);
}, 60_000);

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("freeze requests over the mobile API", () => {
  it("the member asks; Home and the owner's Alerts show it; the front desk can't answer; the owner approves", async () => {
    const info = await callApi(freezeRoute.GET, { token: tokens.member });
    expect(info.status).toBe(200);
    expect(memberFreezeInfoSchema.parse(info.body)).toMatchObject({ membership: { planName: "Quarterly", maxDays: 30, usedDays: 0 }, blocked: null, pending: null });

    const asked = await callApi<{ id: string }>(freezeRequestsRoute.POST, { token: tokens.member, body: { startDate: addDays(today(), 3), days: 15, reason: "TRAVEL", note: "Going home" } });
    expect(asked.status).toBe(201);
    expect(pendingFreezeRequestSchema.parse(asked.body)).toMatchObject({ days: 15, newEndDate: addDays(today(), 95) });

    const home = await callApi(homeSummaryRoute.GET, { token: tokens.member });
    expect(memberHomeSummaryResponseSchema.parse(home.body).freezeRequest).toEqual({ id: asked.body.id, startDate: addDays(today(), 3), days: 15, newEndDate: addDays(today(), 95) });

    const ownerAlerts = staffAlertsResponseSchema.parse((await callApi(alertsRoute.GET, { token: tokens.owner })).body);
    expect(ownerAlerts.freezeRequests).toEqual([expect.objectContaining({ id: asked.body.id, memberName: "Alice Anand", days: 15, reasonLabel: "Travel", note: "Going home", overLimit: false, problem: null })]);
    const deskAlerts = staffAlertsResponseSchema.parse((await callApi(alertsRoute.GET, { token: tokens.desk })).body);
    expect(deskAlerts.freezeRequests).toBeNull();

    const deskTry = await callApi(approveRoute.POST, { token: tokens.desk, params: { requestId: asked.body.id } });
    expect(deskTry.status).toBe(403);

    const approved = await callApi(approveRoute.POST, { token: tokens.owner, params: { requestId: asked.body.id } });
    expect(approved.status).toBe(200);
    expect(freezeApprovedResponseSchema.parse(approved.body)).toEqual({ freezeStart: addDays(today(), 3), freezeEnd: addDays(today(), 17), newEndDate: addDays(today(), 95), overLimit: false });

    const again = await callApi(approveRoute.POST, { token: tokens.owner, params: { requestId: asked.body.id } });
    expect(again.status).toBe(409);
    const after = await callApi(homeSummaryRoute.GET, { token: tokens.member });
    expect(memberHomeSummaryResponseSchema.parse(after.body).freezeRequest).toBeNull();
  });

  it("the member can cancel while it waits, and a decline needs a reason", async () => {
    await db().membershipFreeze.deleteMany({});
    const asked = await callApi<{ id: string }>(freezeRequestsRoute.POST, { token: tokens.member, body: { startDate: addDays(today(), 20), days: 7, reason: "WORK", note: null } });
    expect(asked.status).toBe(201);
    const cancelled = await callApi(freezeCancelRoute.POST, { token: tokens.member, params: { requestId: asked.body.id } });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toEqual({ ok: true });

    const second = await callApi<{ id: string }>(freezeRequestsRoute.POST, { token: tokens.member, body: { startDate: addDays(today(), 20), days: 7, reason: "WORK", note: null } });
    const noReason = await callApi(declineRoute.POST, { token: tokens.owner, params: { requestId: second.body.id }, body: { note: "" } });
    expect(noReason.status).toBe(422);
    const declined = await callApi(declineRoute.POST, { token: tokens.owner, params: { requestId: second.body.id }, body: { note: "Busy season" } });
    expect(declined.status).toBe(200);
    expect(declined.body).toEqual({ ok: true });
    expect((await db().freezeRequest.findUniqueOrThrow({ where: { id: second.body.id } })).status).toBe("DECLINED");
  });
});

describe("guest passes over the mobile API", () => {
  it("the member sends one; the friend shows on Follow-ups as their guest", async () => {
    const before = memberReferralsSchema.parse((await callApi(referralsRoute.GET, { token: tokens.member })).body);
    expect(before).toMatchObject({ enabled: true, passesPerMonth: 2, passesLeft: 2, rewardDays: 15, code: "ALICE1", invites: [] });

    const sent = await callApi(guestPassRoute.POST, { token: tokens.member, body: { name: "Ravi Kumar", phone: "98888 11111", visitDate: today(), agreed: true } });
    expect(sent.status).toBe(201);
    const body = guestPassSentSchema.parse(sent.body);
    expect(body.visitDate).toBe(today());
    expect(body.whatsappUrl).toMatch(/^https:\/\/wa\.me\/919888811111\?text=/);

    const after = memberReferralsSchema.parse((await callApi(referralsRoute.GET, { token: tokens.member })).body);
    expect(after.passesLeft).toBe(1);
    expect(after.invites).toEqual([expect.objectContaining({ name: "Ravi K", status: "visiting", visitDate: today() })]);

    const list = staffFollowUpsResponseSchema.parse((await callApi(followUpsRoute.GET, { token: tokens.desk, query: { scope: "everyone" } })).body);
    const ravi = list.leads.find((l) => l.name === "Ravi Kumar");
    expect(ravi?.guestOf).toEqual({ memberName: "Alice Anand", memberNumber: "M-000001", visitDate: today(), sentAt: expect.any(String) });
  });

  it("refuses a guest pass without the friend's agreement", async () => {
    const r = await callApi(guestPassRoute.POST, { token: tokens.member, body: { name: "Sita", phone: "98888 22222", visitDate: today(), agreed: false } });
    expect(r.status).toBe(422);
  });
});
