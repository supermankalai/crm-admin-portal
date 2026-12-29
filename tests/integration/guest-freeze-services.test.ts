import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, fromDateString, localDate, toDateString } from "@/domain/dates";
import { memberSchema } from "@/lib/validation/members";
import { appDb } from "@/server/db/client";
import { ConflictError, ForbiddenError, ValidationError } from "@/server/errors";
import { generateGymNotifications } from "@/server/notifications";
import { listInbox } from "@/server/services/app-inbox";
import { sellMembership } from "@/server/services/billing/sell";
import { guestPassSettings, memberReferrals, sendGuestPass, updateGuestPassSettings } from "@/server/services/marketing/guest-pass";
import { getLead } from "@/server/services/marketing/queries";
import { completeDeletionRequest } from "@/server/services/deletion-requests";
import { createMember } from "@/server/services/members/commands";
import { approveFreezeRequest, cancelFreezeRequest, declineFreezeRequest, memberFreezeInfo, pendingFreezeRequests, requestFreeze } from "@/server/services/members/freeze-requests";
import { resolveMemberContext, type MemberContext } from "@/server/tenant/member";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Freeze requests (member asks, owner decides), guest passes and the referral reward, as services. */

const TZ = "Asia/Kolkata";
const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const today = () => localDate(new Date(), TZ);
const db = () => getOwnerDb();

let w: World;
let owner: TenantContext;
let desk: TenantContext;
let alice: MemberContext;
let quarterlyId = "";
let noFreezeId = "";
let aliceMembership = "";
let aliceUserId = "";

const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
const ask = (over: object = {}) => ({ startDate: addDays(today(), 3), days: 15, reason: "TRAVEL" as const, note: "Going home", ...over });
const membershipEnd = async () => toDateString((await db().membership.findUniqueOrThrow({ where: { id: aliceMembership } })).endDate);

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  await db().platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100 } });
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ, joinFormEnabled: true, guestPassEnabled: true } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  await db().gymCounter.createMany({ data: [{ gymId: w.gymA.id, key: "member", value: 1 }, { gymId: w.gymA.id, key: "invoice", value: 0 }] });
  quarterlyId = (await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Quarterly", type: "QUARTERLY", priceMinor: 300000, durationDays: 90, allowFreeze: true, maxFreezeDays: 30 } })).id;
  noFreezeId = (await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 200000, durationDays: 30 } })).id;
  aliceUserId = (await db().user.create({ data: { email: "alice@gf.test", name: "Alice", passwordHash: "$argon2id$x" } })).id;
  await db().memberAccount.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: aliceUserId } });
  owner = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  alice = (await resolveMemberContext({ id: aliceUserId, name: "Alice", email: "alice@gf.test", isSuperAdmin: false }, { slug: "gym-a" }))!;
});

beforeEach(async () => {
  await db().notification.deleteMany({});
  await db().freezeRequest.deleteMany({});
  await db().membershipFreeze.deleteMany({});
  await db().guestPass.deleteMany({});
  await db().leadActivity.deleteMany({});
  await db().lead.deleteMany({});
  await db().membership.deleteMany({ where: { memberId: w.memberA.id } });
  aliceMembership = (await db().membership.create({
    data: { gymId: w.gymA.id, memberId: w.memberA.id, planId: quarterlyId, startDate: fromDateString(addDays(today(), -10)), endDate: fromDateString(addDays(today(), 80)), priceMinor: 300000 },
  })).id;
  await db().gym.update({ where: { id: w.gymA.id }, data: { guestPassEnabled: true, guestPassesPerMonth: 1, referralRewardDays: 15, joinFormEnabled: true } });
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("a member asks for a freeze", () => {
  it("shows the plan and its freeze days, then the waiting request", async () => {
    expect(await memberFreezeInfo(alice)).toMatchObject({ membership: { planName: "Quarterly", maxDays: 30, usedDays: 0, endDate: addDays(today(), 80) }, blocked: null, pending: null });
    const r = await requestFreeze(alice, ask(), meta);
    expect(r).toMatchObject({ startDate: addDays(today(), 3), days: 15, reason: "TRAVEL", note: "Going home", newEndDate: addDays(today(), 95) });
    expect(await memberFreezeInfo(alice)).toMatchObject({ pending: { id: r.id }, blocked: expect.stringMatching(/already asked/) });
    await expect(requestFreeze(alice, ask(), meta)).rejects.toThrow(/already asked/);
  });

  it("may ask for more than the days left (staff decide), but not in the past or on a plan without freezing", async () => {
    await expect(requestFreeze(alice, ask({ days: 45 }), meta)).resolves.toMatchObject({ days: 45 });
    await db().freezeRequest.deleteMany({});
    await expect(requestFreeze(alice, ask({ startDate: addDays(today(), -1) }), meta)).rejects.toThrow(ValidationError);
    await db().membership.update({ where: { id: aliceMembership }, data: { planId: noFreezeId } });
    expect((await memberFreezeInfo(alice)).blocked).toMatch(/can't be frozen/);
    await expect(requestFreeze(alice, ask(), meta)).rejects.toThrow(/does not allow freezing/);
  });

  it("can cancel while it waits, not after", async () => {
    const r = await requestFreeze(alice, ask(), meta);
    await cancelFreezeRequest(alice, r.id, meta);
    expect((await db().freezeRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("CANCELLED");
    await expect(cancelFreezeRequest(alice, r.id, meta)).rejects.toThrow(/isn't waiting/);
  });
});

describe("an owner decides", () => {
  it("lists it with the new end date; front desk sees it but can't approve", async () => {
    const r = await requestFreeze(alice, ask({ days: 40 }), meta);
    const [row] = await pendingFreezeRequests(owner);
    expect(row).toMatchObject({ id: r.id, memberName: "Alice Anand", memberNumber: "M-000001", planName: "Quarterly", days: 40, reasonLabel: "Travel", newEndDate: addDays(today(), 120), maxDays: 30, usedDays: 0, overLimit: true, problem: null });
    expect(await pendingFreezeRequests(desk)).toHaveLength(1);
    await expect(approveFreezeRequest(desk, r.id, meta)).rejects.toThrow(ForbiddenError);
  });

  it("approving freezes from the asked day, moves the end date, tells the member, and only once", async () => {
    const r = await requestFreeze(alice, ask(), meta);
    const out = await approveFreezeRequest(owner, r.id, meta);
    expect(out).toEqual({ freezeStart: addDays(today(), 3), freezeEnd: addDays(today(), 17), newEndDate: addDays(today(), 95), overLimit: false });
    expect(await membershipEnd()).toBe(addDays(today(), 95));
    const freeze = await db().membershipFreeze.findFirstOrThrow({ where: { membershipId: aliceMembership } });
    expect(freeze).toMatchObject({ reason: "Travel: Going home" });
    expect(await db().freezeRequest.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: "APPROVED", freezeId: freeze.id, decidedById: w.staff.ownerA.id });
    expect(await db().notification.findMany({ where: { recipientUserId: aliceUserId } })).toEqual([expect.objectContaining({ type: "FREEZE_APPROVED", title: "Freeze approved" })]);
    await expect(approveFreezeRequest(owner, r.id, meta)).rejects.toThrow(ConflictError);
    await expect(declineFreezeRequest(owner, r.id, "No", meta)).rejects.toThrow(/already answered/);
  });

  it("a request whose day has passed starts today and keeps its length", async () => {
    const r = await requestFreeze(alice, ask(), meta);
    await db().freezeRequest.update({ where: { id: r.id }, data: { startDate: fromDateString(addDays(today(), -2)) } });
    expect(await approveFreezeRequest(owner, r.id, meta)).toMatchObject({ freezeStart: today(), freezeEnd: addDays(today(), 14) });
    expect((await db().membership.findUniqueOrThrow({ where: { id: aliceMembership } })).status).toBe("FROZEN");
  });

  it("declining keeps the plan and tells the member why", async () => {
    const r = await requestFreeze(alice, ask(), meta);
    await declineFreezeRequest(owner, r.id, "You have PT that week. Call the desk.", meta);
    expect(await membershipEnd()).toBe(addDays(today(), 80));
    expect(await db().freezeRequest.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: "DECLINED", declineNote: "You have PT that week. Call the desk." });
    const [n] = await db().notification.findMany({ where: { recipientUserId: aliceUserId } });
    expect(n).toMatchObject({ type: "FREEZE_DECLINED", body: "\"You have PT that week. Call the desk.\" Your plan stays active." });
  });

  it("a cancelled request can't be approved", async () => {
    const r = await requestFreeze(alice, ask(), meta);
    await cancelFreezeRequest(alice, r.id, meta);
    await expect(approveFreezeRequest(owner, r.id, meta)).rejects.toThrow(/member cancelled/);
  });

  it("alerts owners (not the front desk) once, and the app shows it as SYSTEM for older APKs", async () => {
    const r = await requestFreeze(alice, ask(), meta);
    await db().$transaction((tx) => generateGymNotifications(tx as never, w.gymA.id));
    await db().$transaction((tx) => generateGymNotifications(tx as never, w.gymA.id));
    expect(await db().notification.findMany({ where: { type: "FREEZE_REQUEST" }, select: { recipientUserId: true, entityId: true } })).toEqual([{ recipientUserId: w.users.ownerA.id, entityId: r.id }]);
    await approveFreezeRequest(owner, r.id, meta);
    const inbox = await listInbox({ kind: "member", user: alice.user, member: alice } as never, { limit: 10 });
    expect(inbox.items[0]).toMatchObject({ type: "SYSTEM", title: "Freeze approved", target: "membership" });
  });
});

describe("guest passes", () => {
  const pass = (over: object = {}) => ({ name: "Rahul Kumar", phone: "98765 43210", visitDate: addDays(today(), 2), agreed: true as const, ...over });

  it("shows the member's code, share link and passes left", async () => {
    expect(await memberReferrals(alice)).toMatchObject({ enabled: true, passesPerMonth: 1, passesLeft: 1, rewardDays: 15, earnedDays: 0, code: "ALICE1", blocked: null, invites: [] });
    expect((await memberReferrals(alice)).shareUrl).toMatch(/\/join.*\?src=referral&ref=ALICE1$/);
    await db().gym.update({ where: { id: w.gymA.id }, data: { joinFormEnabled: false } });
    expect((await memberReferrals(alice)).shareUrl).toBeNull();
  });

  it("sends one: the friend becomes a lead and the member gets the WhatsApp message to send", async () => {
    const out = await sendGuestPass(alice, pass(), meta);
    expect(out.whatsappUrl).toMatch(/^https:\/\/wa\.me\/919876543210\?text=Hi%20Rahul!/);
    expect(out.message).toContain("Gym A");
    const lead = await db().lead.findFirstOrThrow({ where: { gymId: w.gymA.id } });
    expect(lead).toMatchObject({ firstName: "Rahul", lastName: "Kumar", source: "REFERRAL", referredByMemberId: w.memberA.id });
    expect(lead.nextFollowUpNote).toMatch(/^Guest of Alice Anand: free visit on /);
    const r = await memberReferrals(alice);
    expect(r).toMatchObject({ passesLeft: 0, blocked: expect.stringMatching(/used this month/), invites: [{ name: "Rahul K", status: "visiting", visitDate: addDays(today(), 2) }] });
    await expect(sendGuestPass(alice, pass({ phone: "98765 43299" }), meta)).rejects.toThrow("You've used this month's guest pass.");
  });

  it("the lead page says the friend agreed through the guest pass, and why nothing goes by itself", async () => {
    await sendGuestPass(alice, pass(), meta);
    const lead = await db().lead.findFirstOrThrow({ where: { gymId: w.gymA.id } });
    const view = (await getLead(owner, lead.id)).automation;
    expect(view).toMatchObject({ agreement: { source: "GUEST_PASS" }, guest: true, upcoming: [], stopped: null, canStop: false, canResume: false });
  });

  it("gives one neutral answer for a number it can't take, and checks the day and the plan", async () => {
    await createMember(owner, memberSchema.parse({ firstName: "Known", lastName: "Member", dateOfBirth: "", healthNotes: "", email: "", phone: "+91 95000 11111", address: "", emergencyContact: { name: "", phone: "", relation: "" } }), meta);
    await expect(sendGuestPass(alice, pass({ phone: "95000 11111" }), meta)).rejects.toThrow("This number can't get a guest pass. Ask the front desk.");
    await expect(sendGuestPass(alice, pass({ visitDate: addDays(today(), 15) }), meta)).rejects.toThrow(/next 14 days/);
    await db().membership.update({ where: { id: aliceMembership }, data: { endDate: fromDateString(addDays(today(), -1)) } });
    await expect(sendGuestPass(alice, pass(), meta)).rejects.toThrow(/while your plan is active/);
  });

  it("is off when the gym turns it off", async () => {
    await updateGuestPassSettings(owner, { guestPassEnabled: false, guestPassesPerMonth: 2, referralRewardDays: 10 }, meta);
    expect(await guestPassSettings(owner)).toEqual({ guestPassEnabled: false, guestPassesPerMonth: 2, referralRewardDays: 10 });
    expect((await memberReferrals(alice)).blocked).toBe("Guest passes are off at this gym.");
    await expect(sendGuestPass(alice, pass(), meta)).rejects.toThrow(/off at this gym/);
    await expect(updateGuestPassSettings(desk, { guestPassEnabled: true, guestPassesPerMonth: 1, referralRewardDays: 15 }, meta)).rejects.toThrow(ForbiddenError);
  });
});

describe("the referral reward", () => {
  const sale = (memberId: string) => ({ memberId, planId: quarterlyId, startDate: today(), payNow: "none" as const, amount: "", method: "CASH" as const, reference: null, amountMinor: null });

  it("adds the gym's days to the referrer's plan once, and tells them", async () => {
    await sendGuestPass(alice, { name: "Rahul Kumar", phone: "98765 43210", visitDate: today(), agreed: true }, meta);
    const friend = await createMember(owner, memberSchema.parse({ firstName: "Rahul", lastName: "Kumar", dateOfBirth: "", healthNotes: "", email: "", phone: "+91 98765 43210", address: "", emergencyContact: { name: "", phone: "", relation: "" } }), meta);
    await sellMembership(desk, sale(friend.id), meta);
    expect(await membershipEnd()).toBe(addDays(today(), 95));
    expect(await db().lead.findFirstOrThrow({ where: { gymId: w.gymA.id } })).toMatchObject({ stage: "JOINED", referralRewardDays: 15 });
    expect(await db().notification.findMany({ where: { recipientUserId: aliceUserId } })).toEqual([expect.objectContaining({ type: "REFERRAL_REWARD", body: "Rahul joined. 15 days were added to your plan." })]);
    expect(await memberReferrals(alice)).toMatchObject({ earnedDays: 15, invites: [{ name: "Rahul K", status: "joined", rewardDays: 15 }] });
    // A second sale (renewal) gives nothing more.
    await sellMembership(desk, { ...sale(friend.id), startDate: addDays(today(), 90) }, meta);
    expect(await membershipEnd()).toBe(addDays(today(), 95));
  });

  it("adds to the end date another change just set, not to the one it read before (no lost freeze days)", async () => {
    await sendGuestPass(alice, { name: "Rahul Kumar", phone: "98765 43230", visitDate: today(), agreed: true }, meta);
    const friend = await createMember(owner, memberSchema.parse({ firstName: "Rahul", lastName: "Kumar", dateOfBirth: "", healthNotes: "", email: "", phone: "+91 98765 43230", address: "", emergencyContact: { name: "", phone: "", relation: "" } }), meta);
    let sold: Promise<unknown> = Promise.resolve();
    // A desk freeze moves Alice's end date by 10 days while the friend's plan is being sold.
    await db().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "gym-admin-portal"."Membership" WHERE id = ${aliceMembership} FOR UPDATE`;
      sold = sellMembership(desk, sale(friend.id), meta);
      await new Promise((r) => setTimeout(r, 700));
      await tx.membership.update({ where: { id: aliceMembership }, data: { endDate: fromDateString(addDays(today(), 90)) } });
    });
    await sold;
    expect(await membershipEnd()).toBe(addDays(today(), 105));
  });

  it("with no current plan, nothing is added and the lead says so", async () => {
    await sendGuestPass(alice, { name: "Rahul Kumar", phone: "98765 43220", visitDate: today(), agreed: true }, meta);
    await db().membership.update({ where: { id: aliceMembership }, data: { endDate: fromDateString(addDays(today(), -1)) } });
    const friend = await createMember(owner, memberSchema.parse({ firstName: "Rahul", lastName: "Kumar", dateOfBirth: "", healthNotes: "", email: "", phone: "+91 98765 43220", address: "", emergencyContact: { name: "", phone: "", relation: "" } }), meta);
    await sellMembership(desk, sale(friend.id), meta);
    const lead = await db().lead.findFirstOrThrow({ where: { gymId: w.gymA.id }, include: { activities: true } });
    expect(lead.referralRewardDays).toBe(0);
    expect(lead.activities.some((a) => /no current plan/.test(a.body ?? ""))).toBe(true);
  });
});

describe("erasing a member", () => {
  it("removes their freeze notes and their name from their guests' leads", async () => {
    await sendGuestPass(alice, { name: "Rahul Kumar", phone: "98765 43240", visitDate: today(), agreed: true }, meta);
    const approved = await requestFreeze(alice, { startDate: addDays(today(), 3), days: 5, reason: "MEDICAL", note: "Knee surgery" }, meta);
    await approveFreezeRequest(owner, approved.id, meta);
    await requestFreeze(alice, { startDate: addDays(today(), 20), days: 5, reason: "MEDICAL", note: "Follow-up surgery" }, meta);
    const req = await db().accountDeletionRequest.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: aliceUserId } });
    await completeDeletionRequest(owner, req.id, null, meta);

    const requests = await db().freezeRequest.findMany({ where: { memberId: w.memberA.id } });
    expect(requests.map((r) => [r.status, r.note])).toEqual(expect.arrayContaining([["APPROVED", null], ["CANCELLED", null]]));
    const freezes = await db().membershipFreeze.findMany({ where: { membershipId: aliceMembership } });
    expect(freezes.map((f) => f.reason)).toEqual(["Medical"]);
    const lead = await db().lead.findFirstOrThrow({ where: { gymId: w.gymA.id, createdVia: "GUEST_PASS" }, include: { activities: true } });
    const text = JSON.stringify([lead.sourceDetail, lead.nextFollowUpNote, lead.activities.map((a) => a.body)]);
    expect(text).not.toMatch(/Alice|Anand/);
    expect(lead.sourceDetail).toBe("Guest pass from Deleted member M-000001");

    await db().member.update({ where: { id: w.memberA.id }, data: { firstName: "Alice", lastName: "Anand", deletedAt: null } });
    await db().memberAccount.updateMany({ where: { memberId: w.memberA.id }, data: { status: "ACTIVE" } });
  });
});
