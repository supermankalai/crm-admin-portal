import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, fromDateString, localDate, localDateTime } from "@/domain/dates";
import { leadInputSchema } from "@/lib/validation/marketing";
import { encryptField, phoneBlindIndex } from "@/server/crypto";
import { ValidationError } from "@/server/errors";
import { recordCallOutcome } from "@/server/services/marketing/follow-ups";
import { createLead } from "@/server/services/marketing/leads";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Lead follow-ups (docs/superpowers/specs/2026-12-27-lead-follow-ups-design.md): saving a call's outcome, the list, the summary. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const ALICE_PHONE = "+91 91111 11111";
const today = () => localDate(new Date(), TZ);
const tomorrow = () => addDays(today(), 1);
const db = () => getOwnerDb();
const u = (x: { id: string; name: string; email: string }) => ({ ...x, isSuperAdmin: false });
let w: World;
let owner: TenantContext;
let desk: TenantContext;
let ownerB: TenantContext;
const lead = (ctx: TenantContext, phone: string, firstName = "Priya") => createLead(ctx, leadInputSchema.parse({ firstName, lastName: "M", phone, source: "WALK_IN" }), meta);

/** Everything a save could touch for one lead. */
async function snapshot(leadId: string) {
  return {
    lead: await db().lead.findUniqueOrThrow({ where: { id: leadId } }),
    activities: await db().leadActivity.count({ where: { leadId } }),
    audits: await db().auditLog.count({ where: { entityId: leadId } }),
  };
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.findUniqueOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db().gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await db().gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  await db().gymCounter.create({ data: { gymId: w.gymA.id, key: "member", value: 1 } });
  // Alice has an active monthly membership and phone 91111 11111.
  const monthly = await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 200000, durationDays: 30 } });
  await db().membership.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, planId: monthly.id, startDate: fromDateString(addDays(today(), -5)), endDate: fromDateString(addDays(today(), 25)), priceMinor: 200000 } });
  await db().member.update({
    where: { id: w.memberA.id },
    data: { phoneEnc: encryptField(ALICE_PHONE, { gymId: w.gymA.id, model: "Member", field: "phone", recordId: w.memberA.id }), phoneBlindIndex: phoneBlindIndex(w.gymA.id, ALICE_PHONE) },
  });
  owner = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  ownerB = (await resolveTenant(u(w.users.ownerB), "gym-b"))!;
});

afterAll(disconnectAll);

describe("recording a call outcome", () => {
  it("no answer: sets the next call, keeps the stage, logs a call with the outcome", async () => {
    const { leadId } = await lead(desk, "93000 00001");
    const r = await recordCallOutcome(desk, { leadId, outcome: "NO_ANSWER", dueAt: `${tomorrow()}T11:00`, trialDate: null, note: null, fromCall: true }, meta);
    expect(r).toMatchObject({ outcome: "NO_ANSWER", lost: false, trialStartDate: null });
    expect(r.nextFollowUpAt).toEqual(localDateTime(tomorrow(), "11:00", TZ));
    const l = await db().lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(l).toMatchObject({ stage: "NEW", nextFollowUpNote: "Call again", followUpNotifiedAt: null });
    expect(l.nextFollowUpAt).toEqual(localDateTime(tomorrow(), "11:00", TZ));
    const acts = await db().leadActivity.findMany({ where: { leadId }, orderBy: { at: "asc" } });
    expect(acts.find((a) => a.kind === "CALL")).toMatchObject({ body: "No answer", data: { outcome: "NO_ANSWER" }, staffId: w.staff.deskA.id });
    expect(acts.some((a) => a.kind === "FOLLOW_UP_SET")).toBe(true);
    expect(await db().auditLog.count({ where: { action: "lead.call_outcome", entityId: leadId } })).toBe(1);
  });

  it("talked: a New lead moves to Contacted; Done logs a NOTE with the staff note", async () => {
    const { leadId } = await lead(desk, "93000 00002");
    await recordCallOutcome(desk, { leadId, outcome: "TALKED", dueAt: `${addDays(today(), 3)}T11:00`, trialDate: null, note: "Wants mornings", fromCall: false }, meta);
    const l = await db().lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(l).toMatchObject({ stage: "CONTACTED", nextFollowUpNote: "Wants mornings" });
    expect(await db().leadActivity.findFirst({ where: { leadId, kind: "NOTE" } })).toMatchObject({ body: "Talked, interested: Wants mornings", data: { outcome: "TALKED" } });
    expect(await db().leadActivity.count({ where: { leadId, kind: "STAGE_CHANGED" } })).toBe(1);
  });

  it("busy on a Contacted lead keeps the stage", async () => {
    const { leadId } = await lead(desk, "93000 00008");
    await db().lead.update({ where: { id: leadId }, data: { stage: "CONTACTED" } });
    await recordCallOutcome(desk, { leadId, outcome: "BUSY", dueAt: `${tomorrow()}T18:00`, trialDate: null, note: null, fromCall: true }, meta);
    expect(await db().lead.findUniqueOrThrow({ where: { id: leadId } })).toMatchObject({ stage: "CONTACTED", nextFollowUpNote: "Call back" });
    expect(await db().leadActivity.count({ where: { leadId, kind: "STAGE_CHANGED" } })).toBe(0);
  });

  it("not interested: Lost with reason Not interested any more, no follow-up", async () => {
    const { leadId } = await lead(desk, "93000 00003");
    const r = await recordCallOutcome(desk, { leadId, outcome: "NOT_INTERESTED", dueAt: null, trialDate: null, note: "Too far", fromCall: true }, meta);
    expect(r).toMatchObject({ lost: true, nextFollowUpAt: null, trialStartDate: null });
    expect(await db().lead.findUniqueOrThrow({ where: { id: leadId } })).toMatchObject({ stage: "LOST", lostReason: "NOT_INTERESTED", lostNote: "Too far", nextFollowUpAt: null });
    expect(await db().leadActivity.findFirst({ where: { leadId, kind: "CALL" } })).toMatchObject({ body: "Not interested: Too far", data: { outcome: "NOT_INTERESTED" } });
  });

  it("booked a trial: books it for that day and returns the date", async () => {
    const { leadId } = await lead(desk, "93000 00004");
    const r = await recordCallOutcome(desk, { leadId, outcome: "TRIAL", dueAt: null, trialDate: tomorrow(), note: null, fromCall: true }, meta);
    expect(r).toMatchObject({ trialStartDate: tomorrow(), lost: false });
    expect((await db().lead.findUniqueOrThrow({ where: { id: leadId } })).stage).toBe("TRIAL_BOOKED");
    expect(await db().leadActivity.findFirst({ where: { leadId, kind: "CALL" } })).toMatchObject({ data: { outcome: "TRIAL" } });
    expect(await db().auditLog.count({ where: { action: "lead.trial_booked", entityId: leadId } })).toBe(1);
  });

  it("a refused trial changes nothing", async () => {
    // Alice is a paying member with this phone: the trial booking refuses "Already a member".
    const { leadId } = await lead(desk, ALICE_PHONE, "Alice");
    const before = await snapshot(leadId);
    await expect(recordCallOutcome(desk, { leadId, outcome: "TRIAL", dueAt: null, trialDate: tomorrow(), note: null, fromCall: true }, meta)).rejects.toThrow(/Already a member/);
    expect(await snapshot(leadId)).toEqual(before);
  });

  it("refuses a trial for a lead already in one, a past time, a closed lead, and a read-only gym", async () => {
    const { leadId } = await lead(desk, "93000 00005");
    await recordCallOutcome(desk, { leadId, outcome: "TRIAL", dueAt: null, trialDate: today(), note: null, fromCall: true }, meta);
    await expect(recordCallOutcome(desk, { leadId, outcome: "TRIAL", dueAt: null, trialDate: tomorrow(), note: null, fromCall: true }, meta)).rejects.toThrow(ValidationError);

    const other = (await lead(desk, "93000 00006")).leadId;
    await expect(recordCallOutcome(desk, { leadId: other, outcome: "BUSY", dueAt: `${addDays(today(), -1)}T11:00`, trialDate: null, note: null, fromCall: true }, meta)).rejects.toThrow("Choose a time that hasn't passed.");

    const lost = (await lead(desk, "93000 00009")).leadId;
    await recordCallOutcome(desk, { leadId: lost, outcome: "NOT_INTERESTED", dueAt: null, trialDate: null, note: null, fromCall: true }, meta);
    await expect(recordCallOutcome(desk, { leadId: lost, outcome: "NO_ANSWER", dueAt: `${tomorrow()}T11:00`, trialDate: null, note: null, fromCall: true }, meta)).rejects.toThrow(ValidationError);

    const readOnly = { ...desk, access: { ...desk.access, writable: false } };
    await expect(recordCallOutcome(readOnly, { leadId: other, outcome: "BUSY", dueAt: `${tomorrow()}T11:00`, trialDate: null, note: null, fromCall: true }, meta)).rejects.toThrow();
    expect(await db().leadActivity.count({ where: { leadId: other, kind: { in: ["CALL", "NOTE"] } } })).toBe(0);
  });

  it("an owner can save an outcome on a front desk's lead", async () => {
    const { leadId } = await lead(desk, "93000 00013");
    await recordCallOutcome(owner, { leadId, outcome: "NO_ANSWER", dueAt: `${tomorrow()}T11:00`, trialDate: null, note: null, fromCall: true }, meta);
    expect(await db().leadActivity.findFirst({ where: { leadId, kind: "CALL" } })).toMatchObject({ staffId: w.staff.ownerA.id });
  });

  it("gym B can't record an outcome on gym A's lead", async () => {
    const { leadId } = await lead(desk, "93000 00010");
    await expect(recordCallOutcome(ownerB, { leadId, outcome: "NO_ANSWER", dueAt: `${tomorrow()}T11:00`, trialDate: null, note: null, fromCall: true }, meta)).rejects.toThrow("Lead not found.");
  });
});

describe("first follow-up on a new lead", () => {
  it("a new lead gets it; an existing open lead gets it too", async () => {
    const input = (phone: string, dueAt: string, note: string) => leadInputSchema.parse({ firstName: "F", phone, source: "WALK_IN", followUp: { dueAt, note } });
    const { leadId } = await createLead(desk, input("93000 00007", `${tomorrow()}T11:00`, ""), meta);
    expect(await db().lead.findUniqueOrThrow({ where: { id: leadId } })).toMatchObject({ nextFollowUpNote: "Follow up", nextFollowUpAt: localDateTime(tomorrow(), "11:00", TZ) });
    expect(await db().leadActivity.count({ where: { leadId, kind: "FOLLOW_UP_SET" } })).toBe(1);

    const again = await createLead(desk, input("93000 00007", `${addDays(today(), 3)}T10:00`, "Send prices"), meta);
    expect(again).toEqual({ leadId, existing: true });
    expect(await db().lead.findUniqueOrThrow({ where: { id: leadId } })).toMatchObject({ nextFollowUpNote: "Send prices", nextFollowUpAt: localDateTime(addDays(today(), 3), "10:00", TZ) });
  });

  it("refuses a first follow-up in the past and adds nothing", async () => {
    const before = await db().lead.count();
    await expect(createLead(desk, leadInputSchema.parse({ firstName: "P", phone: "93000 00011", source: "WALK_IN", followUp: { dueAt: `${addDays(today(), -2)}T11:00`, note: "" } }), meta)).rejects.toThrow("Choose a time that hasn't passed.");
    expect(await db().lead.count()).toBe(before);
  });

  it("without one, a new lead has no follow-up as before", async () => {
    const { leadId } = await lead(desk, "93000 00012");
    expect((await db().lead.findUniqueOrThrow({ where: { id: leadId } })).nextFollowUpAt).toBeNull();
  });
});
