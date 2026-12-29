import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, fromDateString, localDate, localDateTime } from "@/domain/dates";
import { leadInputSchema } from "@/lib/validation/marketing";
import { encryptField, phoneBlindIndex } from "@/server/crypto";
import { ValidationError } from "@/server/errors";
import { followUpList, followUpSummary, recordCallOutcome } from "@/server/services/marketing/follow-ups";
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

  it("a trial for a phone several members share asks to book it on the web, and changes nothing", async () => {
    const shared = "+91 92222 22222";
    for (const [n, name] of [[7, "Ravi"], [8, "Rani"]] as const) {
      const m = await db().member.create({ data: { gymId: w.gymA.id, memberNumber: n, firstName: name, lastName: "Family", checkInCode: `FAM0000${n}00` } });
      await db().member.update({ where: { id: m.id }, data: { phoneEnc: encryptField(shared, { gymId: w.gymA.id, model: "Member", field: "phone", recordId: m.id }), phoneBlindIndex: phoneBlindIndex(w.gymA.id, shared) } });
    }
    const { leadId } = await lead(desk, shared, "Ravi");
    const before = await snapshot(leadId);
    await expect(recordCallOutcome(desk, { leadId, outcome: "TRIAL", dueAt: null, trialDate: tomorrow(), note: null, fromCall: true }, meta)).rejects.toThrow("Book this trial on the web, where you can pick who it's for.");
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

describe("the follow-ups list", () => {
  const ids: Record<string, string> = {};
  /** A lead of the desk's (or the owner's), then its date, stage or assignee set directly. */
  async function seed(key: string, ctx: TenantContext, phone: string, data: Record<string, unknown>) {
    ids[key] = (await lead(ctx, phone, key)).leadId;
    if (Object.keys(data).length) await db().lead.update({ where: { id: ids[key] }, data });
  }

  beforeAll(async () => {
    // Start from a clean slate: the tests above left leads and today's outcomes in gym A.
    await db().lead.deleteMany({ where: { gymId: w.gymA.id } });
    await seed("overdueLead", desk, "94000 00001", { nextFollowUpAt: localDateTime(addDays(today(), -1), "10:00", TZ), nextFollowUpNote: "Call again" });
    await seed("todayLead", desk, "94000 00002", { nextFollowUpAt: localDateTime(today(), "23:30", TZ), nextFollowUpNote: "Ask about joining" });
    await seed("tomorrowLead", desk, "94000 00003", { nextFollowUpAt: localDateTime(tomorrow(), "11:00", TZ) });
    await seed("newNoDate", desk, "94000 00004", {});
    await seed("contactedNoDate", desk, "94000 00005", { stage: "CONTACTED" });
    await seed("lostLead", desk, "94000 00006", { stage: "LOST", lostReason: "PRICE", nextFollowUpAt: localDateTime(today(), "12:00", TZ) });
    await seed("ownerLead", owner, "94000 00007", { nextFollowUpAt: localDateTime(today(), "12:00", TZ) });
    await seed("unassignedLead", owner, "94000 00008", { assignedToStaffId: null, nextFollowUpAt: localDateTime(today(), "13:00", TZ) });
  });

  it("buckets by the gym's day, lists New leads without a date from when they came in, hides other undated and closed leads", async () => {
    const r = await followUpList(owner, { scope: "everyone", day: "today" });
    expect(r).toMatchObject({ scope: "everyone", day: "today", today: today() });
    expect(r.counts).toEqual({ overdue: 1, today: 4, tomorrow: 1 });
    expect(r.leads.map((l) => l.id).sort()).toEqual([ids.todayLead, ids.newNoDate, ids.ownerLead, ids.unassignedLead].sort());
    const due = r.leads.map((l) => l.dueAt);
    expect(due).toEqual([...due].sort());
    expect(r.leads.find((l) => l.id === ids.newNoDate)).toMatchObject({ note: "New enquiry", dated: false, stage: "NEW", name: "newNoDate M", firstName: "newNoDate", source: "Walk-in", lastContact: null });
    expect(r.leads.find((l) => l.id === ids.todayLead)).toMatchObject({ note: "Ask about joining", dated: true, phone: expect.stringContaining("94000"), unassigned: false });
    expect((await followUpList(owner, { scope: "everyone", day: "overdue" })).leads.map((l) => l.id)).toEqual([ids.overdueLead]);
    expect((await followUpList(owner, { scope: "everyone", day: "tomorrow" })).leads.map((l) => l.id)).toEqual([ids.tomorrowLead]);
  });

  it("Mine shows my leads and unassigned ones, never a colleague's", async () => {
    const r = await followUpList(desk, { scope: "mine", day: "today" });
    const got = r.leads.map((l) => l.id);
    expect(got).toEqual(expect.arrayContaining([ids.todayLead, ids.newNoDate, ids.unassignedLead]));
    expect(got).not.toContain(ids.ownerLead);
    expect(r.leads.find((l) => l.id === ids.unassignedLead)?.unassigned).toBe(true);
    expect(r.counts.today).toBe(3);
  });

  it("defaults: front desk Mine, owner Everyone; Overdue when today is empty", async () => {
    expect((await followUpList(desk, {})).scope).toBe("mine");
    expect((await followUpList(owner, {})).scope).toBe("everyone");
    expect((await followUpList(owner, {})).day).toBe("today");
    const { leadId } = await lead(ownerB, "94000 00009", "OnlyOverdue");
    await db().lead.update({ where: { id: leadId }, data: { nextFollowUpAt: localDateTime(addDays(today(), -2), "11:00", TZ) } });
    expect(await followUpList(ownerB, {})).toMatchObject({ day: "overdue", counts: { overdue: 1, today: 0, tomorrow: 0 } });
  });

  it("counts a lead once when it is due again later today, and keeps it out of Done today", async () => {
    await seed("a", desk, "94000 00010", { nextFollowUpAt: localDateTime(today(), "00:00", TZ) });
    await seed("b", desk, "94000 00011", { nextFollowUpAt: localDateTime(today(), "00:05", TZ) });
    const before = (await followUpList(desk, { scope: "mine", day: "today" })).progress;
    // "No answer, later today": saved, then moved to 23:59 so the test works at any hour.
    await recordCallOutcome(desk, { leadId: ids.a, outcome: "NO_ANSWER", dueAt: `${tomorrow()}T11:00`, trialDate: null, note: null, fromCall: true }, meta);
    await db().lead.update({ where: { id: ids.a }, data: { nextFollowUpAt: localDateTime(today(), "23:59", TZ) } });
    await recordCallOutcome(desk, { leadId: ids.b, outcome: "TALKED", dueAt: `${addDays(today(), 3)}T11:00`, trialDate: null, note: null, fromCall: true }, meta);
    const r = await followUpList(desk, { scope: "mine", day: "today" });
    expect(r.progress).toEqual({ done: before.done + 2, total: before.total });
    expect(r.leads.map((l) => l.id)).toContain(ids.a);
    expect(r.doneToday.map((d) => d.id)).toEqual([ids.b]);
    expect(r.doneToday[0]).toMatchObject({ name: "b M", outcome: "TALKED", next: { kind: "followUp", at: localDateTime(addDays(today(), 3), "11:00", TZ).toISOString() } });
    expect(r.leads.find((l) => l.id === ids.a)?.lastContact).toMatchObject({ kind: "CALL", outcome: "NO_ANSWER" });
  });

  it("lists leads moved to Lost or booked for a trial today under Done today", async () => {
    await seed("c", desk, "94000 00012", { nextFollowUpAt: localDateTime(today(), "00:10", TZ) });
    await seed("d", desk, "94000 00013", { nextFollowUpAt: localDateTime(today(), "00:15", TZ) });
    await recordCallOutcome(desk, { leadId: ids.c, outcome: "NOT_INTERESTED", dueAt: null, trialDate: null, note: null, fromCall: true }, meta);
    await recordCallOutcome(desk, { leadId: ids.d, outcome: "TRIAL", dueAt: null, trialDate: tomorrow(), note: null, fromCall: false }, meta);
    const done = (await followUpList(desk, { scope: "mine", day: "today" })).doneToday;
    expect(done.find((x) => x.id === ids.c)?.next).toEqual({ kind: "lost" });
    expect(done.find((x) => x.id === ids.d)).toMatchObject({ outcome: "TRIAL", next: { kind: "trial", date: tomorrow() } });
    // Not on the Overdue or Tomorrow views.
    expect((await followUpList(desk, { scope: "mine", day: "tomorrow" })).doneToday).toEqual([]);
  });

  it("the last contact is the latest call, WhatsApp or outcome, not other notes", async () => {
    await seed("e", desk, "94000 00014", { nextFollowUpAt: localDateTime(today(), "00:20", TZ) });
    await db().leadActivity.createMany({
      data: [
        { gymId: w.gymA.id, leadId: ids.e, kind: "WHATSAPP", staffId: w.staff.deskA.id, body: "Opened a WhatsApp chat", at: new Date(Date.now() - 60_000) },
        { gymId: w.gymA.id, leadId: ids.e, kind: "NOTE", staffId: w.staff.deskA.id, body: "Enquired again", at: new Date() },
      ],
    });
    const e = (await followUpList(desk, { scope: "mine", day: "today" })).leads.find((l) => l.id === ids.e);
    expect(e?.lastContact).toMatchObject({ kind: "WHATSAPP", outcome: null });
  });

  it("summary follows the role's scope and is null without Marketing", async () => {
    const s = await followUpSummary(desk);
    const list = await followUpList(desk, { scope: "mine", day: "today" });
    expect(s).toMatchObject({ scope: "mine", overdue: list.counts.overdue, toCall: list.counts.overdue + list.counts.today, done: list.progress.done, total: list.progress.total });
    // Enough of the lead for the after-call sheet when the list is showing another day.
    expect(s!.next).toMatchObject({ id: ids.overdueLead, name: "overdueLead M", firstName: "overdueLead", stage: "NEW", dated: true, phone: expect.stringContaining("94000") });
    expect((await followUpSummary(owner))?.scope).toBe("everyone");
    await db().platformPlan.update({ where: { code: "TEST" }, data: { featureMarketing: false } });
    try {
      expect(await followUpSummary((await resolveTenant(u(w.users.deskA), "gym-a"))!)).toBeNull();
    } finally {
      await db().platformPlan.update({ where: { code: "TEST" }, data: { featureMarketing: true } });
    }
  });

  it("a read-only gym can still see the list", async () => {
    const readOnly = { ...desk, access: { ...desk.access, writable: false } };
    await expect(followUpList(readOnly, {})).resolves.toMatchObject({ scope: "mine" });
  });

  it("a New lead without a sequence is still listed", async () => {
    await seed("noSequence", desk, "94000 00020", {});
    expect((await db().lead.findUniqueOrThrow({ where: { id: ids.noSequence } })).autoStatus).toBeNull();
    const r = await followUpList(desk, { scope: "mine", day: "today" });
    expect(r.leads.find((l) => l.id === ids.noSequence)).toMatchObject({ note: "New enquiry", dated: false });
  });

  it("a New lead with a running sequence isn't, unless staff dated it or the sequence ended", async () => {
    await seed("running", desk, "94000 00021", { autoStatus: "RUNNING", autoStartedAt: new Date() });
    await seed("finished", desk, "94000 00022", { autoStatus: "FINISHED", autoEndReason: "CALL_TASK" });
    const before = await followUpList(desk, { scope: "mine", day: "today" });
    const got = before.leads.map((l) => l.id);
    expect(got).not.toContain(ids.running);
    expect(got).toContain(ids.finished);
    // The day's count follows the same rule as the list.
    expect(before.counts.today).toBe(before.leads.length);
    await db().lead.update({ where: { id: ids.running }, data: { nextFollowUpAt: localDateTime(today(), "23:45", TZ) } });
    const after = await followUpList(desk, { scope: "mine", day: "today" });
    expect(after.leads.map((l) => l.id)).toContain(ids.running);
    expect(after.counts.today).toBe(before.counts.today + 1);
  });
});
