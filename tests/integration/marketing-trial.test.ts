import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, fromDateString, localDate, toDateString } from "@/domain/dates";
import { leadInputSchema } from "@/lib/validation/marketing";
import { encryptField, phoneBlindIndex } from "@/server/crypto";
import { ValidationError } from "@/server/errors";
import { checkInMember } from "@/server/services/checkin";
import { createLead, markLost } from "@/server/services/marketing/leads";
import { bookTrial, updateMarketingSettings } from "@/server/services/marketing/trial";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Booking a free trial: a prospect member with a trial membership, no invoice, and the refusals. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
let w: World;
let owner: TenantContext;
let desk: TenantContext;
let locationId = "";
const lead = (ctx: TenantContext, phone: string, firstName = "Priya") =>
  createLead(ctx, leadInputSchema.parse({ firstName, lastName: "M", phone, source: "WALK_IN" }), meta);
const u = (x: { id: string; name: string; email: string }) => ({ ...x, isSuperAdmin: false });

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  // A gym at its member limit (Alice + one more = 2 of 2).
  const plan = await db.platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 2 } });
  await db.gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ } });
  await db.gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  await db.member.create({ data: { gymId: w.gymA.id, memberNumber: 2, firstName: "Ben", lastName: "B", checkInCode: "BENB000002" } });
  await db.gymCounter.create({ data: { gymId: w.gymA.id, key: "member", value: 2 } });
  locationId = (await db.location.create({ data: { gymId: w.gymA.id, name: "Main" } })).id;
  // Alice has an active monthly membership and phone 91111 11111.
  const monthly = await db.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 200000, durationDays: 30 } });
  await db.membership.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, planId: monthly.id, startDate: fromDateString(addDays(today(), -5)), endDate: fromDateString(addDays(today(), 25)), priceMinor: 200000 } });
  await db.member.update({
    where: { id: w.memberA.id },
    data: { phoneEnc: encryptField("+91 91111 11111", { gymId: w.gymA.id, model: "Member", field: "phone", recordId: w.memberA.id }), phoneBlindIndex: phoneBlindIndex(w.gymA.id, "+91 91111 11111") },
  });
  owner = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
});

afterAll(disconnectAll);

describe("booking a trial", () => {
  let leadId = "";
  let memberId = "";

  it("creates a trial visitor even when the gym is at its member limit", async () => {
    leadId = (await lead(desk, "95555 55555")).leadId;
    const r = await bookTrial(desk, { leadId, startDate: today(), managerOverride: false }, meta);
    memberId = r.memberId;
    const db = getOwnerDb();
    const member = await db.member.findUniqueOrThrow({ where: { id: memberId } });
    expect(member).toMatchObject({ prospect: true, memberNumber: 3, firstName: "Priya", phoneBlindIndex: phoneBlindIndex(w.gymA.id, "95555 55555") });
    const ms = await db.membership.findUniqueOrThrow({ where: { id: r.membershipId }, include: { plan: true } });
    expect(ms.plan.type).toBe("TRIAL");
    expect(ms.priceMinor).toBe(0);
    expect(toDateString(ms.startDate)).toBe(today());
    expect(toDateString(ms.endDate)).toBe(addDays(today(), 2)); // 3 days
    expect(r.endDate).toBe(addDays(today(), 2));
    expect(await db.invoice.count({ where: { memberId } })).toBe(0);
    const l = await db.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(l).toMatchObject({ stage: "TRIAL_BOOKED", memberId, trialMembershipId: r.membershipId });
    expect(l.nextFollowUpAt).not.toBeNull();
    expect(await db.auditLog.count({ where: { action: "lead.trial_booked", entityId: leadId } })).toBe(1);
  });

  it("the trial visitor can check in", async () => {
    const r = await checkInMember(desk, { memberId, locationId, method: "MEMBER_ID" }, meta);
    expect(r.result).toBe("ALLOWED");
  });

  it("refuses someone who is already a member", async () => {
    const { leadId: aliceLead } = await lead(desk, "91111 11111", "Alice");
    await expect(bookTrial(desk, { leadId: aliceLead, startDate: today(), managerOverride: false }, meta)).rejects.toThrow(/Already a member/);
  });

  it("refuses a second trial for the same phone; an owner may override, front desk may not", async () => {
    const db = getOwnerDb();
    await markLost(desk, { leadId, reason: "NO_RESPONSE", note: null }, meta);
    // The trial visitor goes away; a new enquiry from the same phone.
    await db.member.update({ where: { id: memberId }, data: { deletedAt: new Date() } });
    const { leadId: again } = await lead(desk, "95555 55555");
    await expect(bookTrial(desk, { leadId: again, startDate: today(), managerOverride: false }, meta)).rejects.toThrow(/had a free trial/);
    await expect(bookTrial(desk, { leadId: again, startDate: today(), managerOverride: true }, meta)).rejects.toThrow(ValidationError);
    const r = await bookTrial(owner, { leadId: again, startDate: today(), managerOverride: true }, meta);
    expect(r.membershipId).toBeTruthy();
  });

  it("refuses an ex-member unless a manager overrides", async () => {
    const db = getOwnerDb();
    await db.platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100 } });
    const ex = await db.member.create({ data: { gymId: w.gymA.id, memberNumber: 50, firstName: "Ex", lastName: "Member", checkInCode: "EXMB000050", phoneBlindIndex: phoneBlindIndex(w.gymA.id, "96666 66666") } });
    const monthly = await db.membershipPlan.findFirstOrThrow({ where: { gymId: w.gymA.id, type: "MONTHLY" } });
    await db.membership.create({ data: { gymId: w.gymA.id, memberId: ex.id, planId: monthly.id, status: "EXPIRED", startDate: fromDateString(addDays(today(), -100)), endDate: fromDateString(addDays(today(), -70)), priceMinor: 200000 } });
    const { leadId: exLead } = await lead(desk, "96666 66666", "Ex");
    await expect(bookTrial(desk, { leadId: exLead, startDate: today(), managerOverride: false }, meta)).rejects.toThrow(/member before/);
    const r = await bookTrial(owner, { leadId: exLead, startDate: today(), managerOverride: true }, meta);
    expect(r.memberId).toBe(ex.id);
  });
});

describe("settings", () => {
  it("trial length changes the free-trial plan", async () => {
    await updateMarketingSettings(owner, { joinFormEnabled: true, trialDays: 5 }, meta);
    const db = getOwnerDb();
    expect(await db.gym.findUniqueOrThrow({ where: { id: w.gymA.id }, select: { joinFormEnabled: true, trialDays: true } })).toEqual({ joinFormEnabled: true, trialDays: 5 });
    expect((await db.membershipPlan.findFirstOrThrow({ where: { gymId: w.gymA.id, type: "TRIAL" } })).durationDays).toBe(5);
  });

  it("front desk can't change marketing settings", async () => {
    await expect(updateMarketingSettings(desk, { joinFormEnabled: false, trialDays: 3 }, meta)).rejects.toThrow();
  });
});
