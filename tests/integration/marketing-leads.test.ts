import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, localDate } from "@/domain/dates";
import { leadInputSchema, leadUpdateSchema } from "@/lib/validation/marketing";
import { phoneBlindIndex, encryptField } from "@/server/crypto";
import { ForbiddenError, ValidationError } from "@/server/errors";
import { recordCallOutcome } from "@/server/services/marketing/follow-ups";
import { assignLead, createLead, deleteLead, markLost, moveStage, reopenLead, resumeAutomatic, setFollowUp, logActivity, stopAutomatic, updateLead } from "@/server/services/marketing/leads";
import { bookTrial } from "@/server/services/marketing/trial";
import { getLead, leadBoard, marketingOverview } from "@/server/services/marketing/queries";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Leads: who may do what, phone matching, stage rules, history, the overview. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
let w: World;
let owner: TenantContext;
let desk: TenantContext;
let trainer: TenantContext;
let ownerB: TenantContext;
const input = (over: Record<string, unknown> = {}) => leadInputSchema.parse({ firstName: "Priya", lastName: "M", phone: "98765 43210", source: "INSTAGRAM", ...over });
const u = (x: { id: string; name: string; email: string }) => ({ ...x, isSuperAdmin: false });

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const plan = await db.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  const noMarketing = await db.platformPlan.create({ data: { ...plan, id: undefined, code: "NOMKT", name: "No marketing", featureMarketing: false } as never });
  for (const [g, p] of [[w.gymA, plan], [w.gymB, noMarketing]] as const) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: "Asia/Kolkata" } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: p.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  // Alice's phone; and two members sharing a family phone.
  const enc = (id: string, phone: string) => ({ phoneEnc: encryptField(phone, { gymId: w.gymA.id, model: "Member", field: "phone", recordId: id }), phoneBlindIndex: phoneBlindIndex(w.gymA.id, phone) });
  await db.member.update({ where: { id: w.memberA.id }, data: enc(w.memberA.id, "+91 91111 11111") });
  for (const [n, name] of [[5, "Ravi"], [6, "Rani"]] as const) {
    const m = await db.member.create({ data: { gymId: w.gymA.id, memberNumber: n, firstName: name, lastName: "Family", checkInCode: `FAM0000${n}00` } });
    await db.member.update({ where: { id: m.id }, data: enc(m.id, "+91 92222 22222") });
  }
  const tu = await db.user.create({ data: { email: "tina@leads.test", name: "Tina", passwordHash: "$argon2id$x" } });
  await db.staffMember.create({ data: { gymId: w.gymA.id, userId: tu.id, role: "TRAINER" } });
  owner = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  trainer = (await resolveTenant(u({ id: tu.id, name: tu.name, email: tu.email! }), "gym-a"))!;
  ownerB = (await resolveTenant(u(w.users.ownerB), "gym-b"))!;
});

afterAll(disconnectAll);

describe("adding leads", () => {
  let leadId = "";

  it("front desk adds a lead: New, assigned to them, history, audit, phone encrypted", async () => {
    const r = await createLead(desk, input(), meta);
    expect(r.existing).toBe(false);
    leadId = r.leadId;
    const db = getOwnerDb();
    const lead = await db.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(lead).toMatchObject({ stage: "NEW", assignedToStaffId: w.staff.deskA.id, source: "INSTAGRAM" });
    expect(lead.phoneEnc).not.toContain("98765");
    expect(lead.newNotifiedAt).not.toBeNull(); // no alert to yourself
    expect((await db.leadActivity.findMany({ where: { leadId } })).map((a) => a.kind)).toEqual(["CREATED"]);
    expect(await db.auditLog.count({ where: { action: "lead.create", entityId: leadId } })).toBe(1);
  });

  it("the same number written differently finds the open lead", async () => {
    const r = await createLead(desk, input({ phone: "+91 9876543210" }), meta);
    expect(r).toEqual({ leadId, existing: true });
  });

  it("links a lead to the one member with that phone", async () => {
    const r = await createLead(desk, input({ firstName: "Alice", phone: "91111 11111" }), meta);
    const lead = await getLead(desk, r.leadId);
    expect(lead.memberId).toBe(w.memberA.id);
    expect(lead.activities.map((a) => a.kind)).toContain("MATCHED_MEMBER");
  });

  it("doesn't guess when several members share the phone", async () => {
    const r = await createLead(desk, input({ firstName: "Ravi", phone: "92222 22222" }), meta);
    const lead = await getLead(desk, r.leadId);
    expect(lead.memberId).toBeNull();
    expect(lead.matchingMembers).toHaveLength(2);
  });

  it("trainers can't see or add leads", async () => {
    await expect(createLead(trainer, input({ phone: "93333 33333" }), meta)).rejects.toThrow(ForbiddenError);
    await expect(leadBoard(trainer, {})).rejects.toThrow(ForbiddenError);
  });

  it("needs the plan feature", async () => {
    await expect(createLead(ownerB, input(), meta)).rejects.toThrow(ForbiddenError);
  });

  describe("working the lead", () => {
    it("refuses Joined and Trial booked by hand", async () => {
      await expect(moveStage(desk, { leadId, stage: "JOINED" }, meta)).rejects.toThrow(ValidationError);
      await expect(moveStage(desk, { leadId, stage: "TRIAL_BOOKED" }, meta)).rejects.toThrow(/Book trial/);
    });

    it("moves New to Contacted with history", async () => {
      await moveStage(desk, { leadId, stage: "CONTACTED" }, meta);
      const lead = await getLead(desk, leadId);
      expect(lead.stage).toBe("CONTACTED");
      expect(lead.activities.map((a) => a.kind)).toContain("STAGE_CHANGED");
    });

    it("sets a follow-up and logs a WhatsApp chat with a wa.me link", async () => {
      await setFollowUp(desk, { leadId, dueAt: "2030-01-01T11:00", note: "Ask about plans" }, meta);
      const r = await logActivity(desk, { leadId, kind: "WHATSAPP", body: "" }, meta);
      expect(r.waUrl).toBe("https://wa.me/919876543210");
      const lead = await getLead(desk, leadId);
      expect(lead.nextFollowUpNote).toBe("Ask about plans");
    });

    it("front desk can't hand a lead to someone else; the owner can", async () => {
      await expect(assignLead(desk, { leadId, staffId: w.staff.ownerA.id }, meta)).rejects.toThrow(ForbiddenError);
      await assignLead(owner, { leadId, staffId: w.staff.ownerA.id }, meta);
      expect((await getLead(owner, leadId)).assignedTo?.id).toBe(w.staff.ownerA.id);
    });

    it("lost, then reopened", async () => {
      await markLost(desk, { leadId, reason: "PRICE", note: null }, meta);
      expect((await getLead(desk, leadId)).nextFollowUpAt).toBeNull();
      await reopenLead(desk, { leadId }, meta);
      expect((await getLead(desk, leadId)).stage).toBe("CONTACTED");
    });

    it("can't reopen when a newer lead for the same phone is open", async () => {
      await markLost(desk, { leadId, reason: "PRICE", note: null }, meta);
      await createLead(desk, input(), meta);
      await expect(reopenLead(desk, { leadId }, meta)).rejects.toThrow(ValidationError);
    });
  });
});

describe("board", () => {
  it("cards carry the lead's goal and preferred time", async () => {
    const { leadId } = await createLead(desk, input({ firstName: "Goal", phone: "95555 55555", goal: "WEIGHT_LOSS", preferredTime: "EVENING" }), meta);
    const board = await leadBoard(desk, {});
    const card = Object.values(board).flat().find((c) => c.id === leadId)!;
    expect(card.goal).toBe("WEIGHT_LOSS");
    expect(card.preferredTime).toBe("EVENING");
    await deleteLead(owner, { leadId, deleteProspect: false }, meta);
  });
});

describe("overview", () => {
  it("counts leads by source; front desk sees no money", async () => {
    const o = await marketingOverview(desk, { days: 30 });
    expect(o.leads).toBeGreaterThanOrEqual(4);
    expect(o.revenueMinor).toBeNull();
    expect(o.bySource.find((s) => s.source === "INSTAGRAM")!.leads).toBe(o.leads);
    const ownerView = await marketingOverview(owner, { days: 30 });
    expect(ownerView.revenueMinor).toBe(0);
  });
});

describe("deleting", () => {
  it("only owners and managers delete, and the history goes with it", async () => {
    const { leadId } = await createLead(desk, input({ phone: "94444 44444" }), meta);
    await expect(deleteLead(desk, { leadId, deleteProspect: false }, meta)).rejects.toThrow(ForbiddenError);
    await deleteLead(owner, { leadId, deleteProspect: false }, meta);
    expect(await getOwnerDb().lead.count({ where: { id: leadId } })).toBe(0);
    expect(await getOwnerDb().leadActivity.count({ where: { leadId } })).toBe(0);
  });
});

describe("WhatsApp agreement and automatic messages (follow-ups part 2)", () => {
  const DAY = 86_400_000;
  const db = () => getOwnerDb();
  const row = (id: string) => db().lead.findUniqueOrThrow({ where: { id } });
  const running = (id: string) => db().lead.update({ where: { id }, data: { autoStatus: "RUNNING", autoStartedAt: new Date(Date.now() - 2 * DAY) } });
  const queued = (leadId: string, kind: "LEAD_REMINDER_1" | "TRIAL_TOMORROW") =>
    db().whatsAppMessage.create({ data: { gymId: w.gymA.id, leadId, kind, dedupeKey: `test:${kind}:${leadId}`, paramsEnc: "x", notAfter: new Date(Date.now() + DAY) } });
  const statuses = async (leadId: string) => (await db().whatsAppMessage.findMany({ where: { leadId }, orderBy: { kind: "asc" } })).map((m) => m.status);
  const edit = (leadId: string, phone: string, over: Record<string, unknown>) =>
    updateLead(desk, leadUpdateSchema.parse({ leadId, firstName: "Priya", lastName: "M", phone, source: "INSTAGRAM", assignedToStaffId: w.staff.deskA.id, ...over }), meta);
  const tomorrow = () => addDays(localDate(new Date(), "Asia/Kolkata"), 1);

  it("Add enquiry records the WhatsApp agreement", async () => {
    const before = Date.now();
    const { leadId } = await createLead(desk, input({ phone: "96000 00001", whatsappAgreed: true }), meta);
    const l = await row(leadId);
    expect(l).toMatchObject({ whatsappUpdates: true, whatsappUpdatesSource: "STAFF", whatsappUpdatesById: w.staff.deskA.id, marketingConsent: false, consentAt: null });
    expect(l.whatsappUpdatesAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    // Ticking is not contact: nothing is logged that would read as a call or a chat.
    expect((await db().leadActivity.findMany({ where: { leadId } })).map((a) => a.kind)).toEqual(["CREATED"]);
    expect(await db().auditLog.count({ where: { action: "lead.whatsapp_agreed", entityId: leadId } })).toBe(1);
  });

  it("without the tick nothing is recorded; enquiring again with it records it on the open lead once", async () => {
    const { leadId } = await createLead(desk, input({ phone: "96000 00002" }), meta);
    expect(await row(leadId)).toMatchObject({ whatsappUpdates: false, whatsappUpdatesAt: null, whatsappUpdatesSource: null });
    await createLead(desk, input({ phone: "96000 00002", whatsappAgreed: true }), meta);
    const first = (await row(leadId)).whatsappUpdatesAt!;
    expect(first).not.toBeNull();
    await createLead(owner, input({ phone: "96000 00002", whatsappAgreed: true }), meta);
    expect(await row(leadId)).toMatchObject({ whatsappUpdatesAt: first, whatsappUpdatesById: w.staff.deskA.id });
  });

  it("unticking withdraws and stops", async () => {
    const { leadId } = await createLead(desk, input({ phone: "96000 00003", whatsappAgreed: true }), meta);
    await running(leadId);
    await queued(leadId, "LEAD_REMINDER_1");
    await queued(leadId, "TRIAL_TOMORROW");
    await edit(leadId, "96000 00003", { whatsappAgreed: false });
    expect(await row(leadId)).toMatchObject({ whatsappUpdates: false, whatsappUpdatesAt: null, whatsappUpdatesSource: null, whatsappUpdatesById: null, autoStatus: "STOPPED", autoEndReason: "NO_CONSENT" });
    expect(await statuses(leadId)).toEqual(["CANCELLED", "CANCELLED"]);
    expect(await db().auditLog.count({ where: { action: "lead.whatsapp_withdrawn", entityId: leadId } })).toBe(1);
  });

  it("ticking on Edit lead records the agreement; an edit without the field leaves it alone", async () => {
    const { leadId } = await createLead(desk, input({ phone: "96000 00004" }), meta);
    await edit(leadId, "96000 00004", { whatsappAgreed: true });
    const agreed = await row(leadId);
    expect(agreed).toMatchObject({ whatsappUpdates: true, whatsappUpdatesSource: "STAFF", whatsappUpdatesById: w.staff.deskA.id });
    await edit(leadId, "96000 00004", { note: "Prefers evenings" });
    expect((await row(leadId)).whatsappUpdatesAt).toEqual(agreed.whatsappUpdatesAt);
  });

  it("an old join-page tick survives an edit", async () => {
    const { leadId } = await createLead(desk, input({ phone: "96000 00005" }), meta);
    await db().lead.update({ where: { id: leadId }, data: { whatsappUpdates: true } });
    await edit(leadId, "96000 00005", { whatsappAgreed: false });
    expect(await row(leadId)).toMatchObject({ whatsappUpdates: true, whatsappUpdatesAt: null });
  });

  it("staff can stop and turn back on", async () => {
    const { leadId } = await createLead(desk, input({ phone: "96000 00006", whatsappAgreed: true }), meta);
    await running(leadId);
    await queued(leadId, "LEAD_REMINDER_1");
    await stopAutomatic(desk, { leadId }, meta);
    const stopped = await row(leadId);
    expect(stopped).toMatchObject({ autoStatus: "STOPPED", autoEndReason: "STAFF", autoOffById: w.staff.deskA.id });
    expect(stopped.autoOffAt).not.toBeNull();
    expect(await statuses(leadId)).toEqual(["CANCELLED"]);
    const log = await db().leadActivity.findMany({ where: { leadId, kind: "AUTO_STOPPED" } });
    expect(log.map((a) => a.body)).toEqual([`Automatic messages stopped by ${w.users.deskA.name}`]);

    await resumeAutomatic(desk, { leadId }, meta);
    const back = await row(leadId);
    expect(back).toMatchObject({ autoStatus: "RUNNING", autoOffAt: null, autoOffById: null, autoEndReason: null, autoEndedAt: null });
    expect(back.autoShiftDays).toBeGreaterThanOrEqual(0);
    expect((await db().leadActivity.findMany({ where: { leadId, kind: "AUTO_STOPPED" }, orderBy: { at: "asc" } })).map((a) => a.body)).toEqual([
      `Automatic messages stopped by ${w.users.deskA.name}`,
      "Automatic messages turned back on",
    ]);
    await expect(stopAutomatic(trainer, { leadId }, meta)).rejects.toThrow(ForbiddenError);
  });

  it("turning back on after a reply doesn't restart the reminders", async () => {
    const { leadId } = await createLead(desk, input({ phone: "96000 00007", whatsappAgreed: true }), meta);
    await db().lead.update({ where: { id: leadId }, data: { autoStatus: "STOPPED", autoEndReason: "REPLIED", autoEndedAt: new Date() } });
    await stopAutomatic(desk, { leadId }, meta);
    await resumeAutomatic(desk, { leadId }, meta);
    expect(await row(leadId)).toMatchObject({ autoStatus: "STOPPED", autoEndReason: "REPLIED", autoOffAt: null });
  });

  it("Talked in the app stops the reminders", async () => {
    const { leadId } = await createLead(desk, input({ phone: "96000 00008", whatsappAgreed: true }), meta);
    await running(leadId);
    await recordCallOutcome(desk, { leadId, outcome: "TALKED", dueAt: `${tomorrow()}T11:00`, trialDate: null, note: null, fromCall: true }, meta);
    expect(await row(leadId)).toMatchObject({ autoStatus: "STOPPED", autoEndReason: "TALKED" });
  });

  it("moving to Lost stops the reminders", async () => {
    const { leadId } = await createLead(desk, input({ phone: "96000 00009", whatsappAgreed: true }), meta);
    await running(leadId);
    await markLost(desk, { leadId, reason: "PRICE", note: null }, meta);
    expect(await row(leadId)).toMatchObject({ autoStatus: "STOPPED", autoEndReason: "LOST" });
  });

  it("booking a trial carries the agreement with its source", async () => {
    const { leadId } = await createLead(desk, input({ phone: "96000 00010", whatsappAgreed: true }), meta);
    await running(leadId);
    const { memberId } = await bookTrial(desk, { leadId, startDate: tomorrow(), managerOverride: false }, meta);
    expect(await row(leadId)).toMatchObject({ autoStatus: "STOPPED", autoEndReason: "TRIAL_BOOKED" });
    expect(await db().member.findUniqueOrThrow({ where: { id: memberId } })).toMatchObject({ whatsappOptIn: true, whatsappOptInSource: "STAFF" });
  });
});
