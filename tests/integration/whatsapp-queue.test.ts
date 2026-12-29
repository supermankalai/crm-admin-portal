import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, formatDate, fromDateString, localDate, localDateTime, type DateString } from "@/domain/dates";
import { formatMoney } from "@/domain/money";
import { normalisePhone } from "@/domain/phone";
import { WA_DEFAULT_BODY, WA_LEAD_KINDS, type WaLeadKind } from "@/domain/whatsapp";
import { joinFormSchema } from "@/lib/validation/marketing";
import { memberSchema } from "@/lib/validation/members";
import { phoneBlindIndex } from "@/server/crypto";
import { ForbiddenError } from "@/server/errors";
import { recordPayment, refundPayment, voidInvoice } from "@/server/services/billing/payments";
import { sellMembership } from "@/server/services/billing/sell";
import { submitJoinForm } from "@/server/services/marketing/join-form";
import { leadCrypto } from "@/server/services/marketing/shared";
import { bookTrial } from "@/server/services/marketing/trial";
import { createMember } from "@/server/services/members/commands";
import { importMembers } from "@/server/services/members/import";
import { bulkConsent, setConsent } from "@/server/services/whatsapp/consent";
import { queueDailyReminders, queueLeadMessage } from "@/server/services/whatsapp/queue";
import { sendDue } from "@/server/services/whatsapp/send";
import { messageCrypto, whatsappCrypto } from "@/server/services/whatsapp/shared";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { FakeWhatsAppGraph } from "../support/fake-whatsapp";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Which automatic messages get queued, and when (design: "The four messages", "Consent"). */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const DAY = 86_400_000;
const today = () => localDate(new Date(), TZ);
let w: World;
let owner: TenantContext;
let desk: TenantContext;
let monthlyId = "";
let trialPlanId = "";
let phoneN = 100;
const u = (x: { id: string; name: string; email: string }) => ({ ...x, isSuperAdmin: false });
const db = () => getOwnerDb();
const msgs = (kind?: string, memberId?: string) => db().whatsAppMessage.findMany({ where: { gymId: w.gymA.id, ...(kind ? { kind: kind as never } : {}), ...(memberId ? { memberId } : {}) }, orderBy: { createdAt: "asc" } });
const nextPhone = () => `98100 ${String(++phoneN).padStart(5, "0")}`;
const newMember = async (optIn = true) =>
  (await createMember(owner, memberSchema.parse({ firstName: "Priya", lastName: "S", email: "", phone: nextPhone(), address: "", dateOfBirth: "", healthNotes: "", emergencyContact: { name: "", phone: "", relation: "" }, whatsappOptIn: optIn }), meta)).id;
const sale = (memberId: string, startDate: DateString = today(), payNow: "none" | "full" = "none") => ({
  memberId,
  planId: monthlyId,
  startDate,
  payNow,
  amount: "",
  method: "CASH" as const,
  reference: null,
  amountMinor: null,
});
/** A membership ending on `end`, made directly so its dates can be anything. */
async function membershipEnding(memberId: string, end: DateString, over: { planId?: string; status?: "ACTIVE" | "FROZEN" } = {}) {
  return db().membership.create({
    data: { gymId: w.gymA.id, memberId, planId: over.planId ?? monthlyId, startDate: fromDateString(addDays(end, -29)), endDate: fromDateString(end), priceMinor: 300000, status: over.status ?? "ACTIVE" },
  });
}
const at = (hhmm: string, date = today()) => localDateTime(date, hhmm, TZ);

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  await db().platformPlan.updateMany({ data: { featureMarketing: true, maxMembers: 500 } });
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ, joinFormEnabled: true, name: "Iron Temple" } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - DAY), currentPeriodEnd: new Date(Date.now() + 30 * DAY) } });
  await db().gymCounter.createMany({ data: [{ gymId: w.gymA.id, key: "member", value: 1 }, { gymId: w.gymA.id, key: "invoice", value: 0 }] });
  monthlyId = (await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 300000, durationDays: 30 } })).id;
  trialPlanId = (await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Free trial", type: "TRIAL", priceMinor: 0, durationDays: 3 } })).id;
  owner = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
});

beforeEach(async () => {
  await db().whatsAppMessage.deleteMany({});
  await db().whatsAppTemplate.deleteMany({});
  await db().whatsAppConnection.deleteMany({});
  await db().rateLimitBucket.deleteMany({});
  await db().whatsAppConnection.create({
    data: { gymId: w.gymA.id, wabaId: "5550001", phoneNumberId: "5550002", displayPhone: "+91 98765 43210", verifiedName: "Iron Temple", connectedById: w.staff.ownerA.id, tokenEnc: "x" },
  });
  for (const kind of ["WELCOME", "EXPIRING", "EXPIRED", "PAYMENT"] as const) {
    await db().whatsAppTemplate.create({ data: { gymId: w.gymA.id, kind, enabled: true, liveName: `gp_${kind.toLowerCase()}_1`, liveBody: "x", liveVersion: 1, daysBefore: 3 } });
  }
});

afterAll(disconnectAll);

describe("welcome", () => {
  it("is queued for a new member who agreed, with their first name and the gym's name", async () => {
    const id = await newMember();
    const [m] = await msgs("WELCOME", id);
    expect(m).toMatchObject({ status: "QUEUED", dedupeKey: `welcome:${id}` });
    expect(messageCrypto(w.gymA.id, m.id).decParams(m.paramsEnc)).toEqual({ name: "Priya", gym: "Iron Temple" });
    expect(m.notAfter.getTime() - m.createdAt.getTime()).toBe(48 * 3_600_000);
  });

  it("is not queued without agreement, when switched off, when not connected, or for imported members", async () => {
    await newMember(false);
    await db().whatsAppTemplate.update({ where: { gymId_kind: { gymId: w.gymA.id, kind: "WELCOME" } }, data: { enabled: false } });
    await newMember();
    await db().whatsAppTemplate.update({ where: { gymId_kind: { gymId: w.gymA.id, kind: "WELCOME" } }, data: { enabled: true } });
    await db().whatsAppConnection.update({ where: { gymId: w.gymA.id }, data: { status: "DISCONNECTED" } });
    await newMember();
    await db().whatsAppConnection.update({ where: { gymId: w.gymA.id }, data: { status: "CONNECTED" } });
    await importMembers(owner, [{ line: 2, firstName: "Imran", lastName: "K", phone: nextPhone() }], meta);
    expect(await msgs("WELCOME")).toHaveLength(0);
  });

  it("is not queued when the approved wording is paused by Meta", async () => {
    await db().whatsAppTemplate.update({ where: { gymId_kind: { gymId: w.gymA.id, kind: "WELCOME" } }, data: { liveBlocked: true } });
    await newMember();
    expect(await msgs("WELCOME")).toHaveLength(0);
  });
});

describe("join page and trial visitors", () => {
  it("keeps the WhatsApp tick on the lead, carries it to the trial visitor, and welcomes them when they join", async () => {
    const phone = nextPhone();
    await submitJoinForm("gym-a", joinFormSchema.parse({ name: "Nisha Rao", phone, consent: false, whatsappUpdates: true, website: "", src: "", c: "" }), meta);
    const lead = await db().lead.findFirstOrThrow({ where: { gymId: w.gymA.id, firstName: "Nisha" } });
    expect(lead.whatsappUpdates).toBe(true);

    const { memberId } = await bookTrial(desk, { leadId: lead.id, startDate: today(), managerOverride: false }, meta);
    expect(await db().member.findUniqueOrThrow({ where: { id: memberId } })).toMatchObject({ prospect: true, whatsappOptIn: true, whatsappOptInSource: "JOIN_FORM" });
    expect(await msgs("WELCOME", memberId)).toHaveLength(0);

    await sellMembership(owner, sale(memberId, addDays(today(), 3)), meta);
    expect(await msgs("WELCOME", memberId)).toHaveLength(1);
  });

  it("leaves a trial visitor without the tick switched off", async () => {
    await submitJoinForm("gym-a", joinFormSchema.parse({ name: "Ravi Iyer", phone: nextPhone(), consent: true, website: "", src: "", c: "" }), meta);
    const lead = await db().lead.findFirstOrThrow({ where: { gymId: w.gymA.id, firstName: "Ravi" } });
    expect(lead.whatsappUpdates).toBe(false);
    const { memberId } = await bookTrial(desk, { leadId: lead.id, startDate: today(), managerOverride: false }, meta);
    expect((await db().member.findUniqueOrThrow({ where: { id: memberId } })).whatsappOptIn).toBe(false);
  });
});

describe("payment", () => {
  it("is queued for every payment above zero, with the amount and date", async () => {
    const id = await newMember();
    const { invoiceId } = await sellMembership(owner, sale(id), meta);
    await recordPayment(owner, { invoiceId, amount: 100000, method: "CASH", reference: null }, meta);
    await recordPayment(owner, { invoiceId, amount: 200000, method: "CARD", reference: null }, meta);
    const pays = await msgs("PAYMENT", id);
    expect(pays).toHaveLength(2);
    const values = messageCrypto(w.gymA.id, pays[1].id).decParams(pays[1].paramsEnc);
    expect(values).toMatchObject({ name: "Priya", gym: "Iron Temple", amount: formatMoney(200000, "INR") });
    expect(values.paid_on).toMatch(/\d/);
  });

  it("is queued once when paid in full at the sale, and not at all when nothing is paid", async () => {
    const a = await newMember();
    await sellMembership(owner, sale(a, today(), "full"), meta);
    expect(await msgs("PAYMENT", a)).toHaveLength(1);
    const b = await newMember();
    await sellMembership(owner, sale(b), meta);
    expect(await msgs("PAYMENT", b)).toHaveLength(0);
  });

  it("is cancelled by a full refund before it is sent, but not by a partial one", async () => {
    const id = await newMember();
    const { invoiceId } = await sellMembership(owner, sale(id), meta);
    const p1 = await recordPayment(owner, { invoiceId, amount: 100000, method: "CASH", reference: null }, meta);
    const p2 = await recordPayment(owner, { invoiceId, amount: 100000, method: "CASH", reference: null }, meta);
    await refundPayment(owner, { paymentId: p1.paymentId, amount: 100000, reason: "Mistake", cancelMembership: false }, meta);
    await refundPayment(owner, { paymentId: p2.paymentId, amount: 50000, reason: "Discount", cancelMembership: false }, meta);
    const byKey = Object.fromEntries((await msgs("PAYMENT", id)).map((m) => [m.dedupeKey, m.status]));
    expect(byKey).toEqual({ [`payment:${p1.paymentId}`]: "CANCELLED", [`payment:${p2.paymentId}`]: "QUEUED" });
  });
});

describe("expiring and expired", () => {
  // Each case starts with only its own members (earlier ones are removed, so they get no reminders).
  beforeEach(async () => {
    await db().member.updateMany({ where: { gymId: w.gymA.id, deletedAt: null }, data: { deletedAt: new Date() } });
  });

  it("waits for 9am, queues once however often the job runs, and carries the plan and end date", async () => {
    const id = await newMember();
    const m = await membershipEnding(id, addDays(today(), 3));
    expect(await queueDailyReminders(db(), w.gymA.id, at("08:59"))).toEqual({ expiring: 0, expired: 0 });
    for (let i = 0; i < 60; i++) await queueDailyReminders(db(), w.gymA.id, at("09:00"));
    const [msg, ...more] = await msgs("EXPIRING", id);
    expect(more).toHaveLength(0);
    expect(msg.dedupeKey).toBe(`expiring:${m.id}:${addDays(today(), 3)}`);
    expect(messageCrypto(w.gymA.id, msg.id).decParams(msg.paramsEnc)).toMatchObject({ name: "Priya", gym: "Iron Temple", plan: "Monthly" });
  });

  it("skips members who already renewed, trials and frozen memberships", async () => {
    const renewed = await newMember();
    await membershipEnding(renewed, addDays(today(), 3));
    await membershipEnding(renewed, addDays(today(), 33));
    const trial = await newMember();
    await membershipEnding(trial, addDays(today(), 3), { planId: trialPlanId });
    const frozen = await newMember();
    await membershipEnding(frozen, addDays(today(), 3), { status: "FROZEN" });
    await queueDailyReminders(db(), w.gymA.id, at("10:00"));
    expect(await msgs("EXPIRING")).toHaveLength(0);
  });

  it("sends 'expired' the day after the end date", async () => {
    const id = await newMember();
    await membershipEnding(id, addDays(today(), -1));
    expect(await queueDailyReminders(db(), w.gymA.id, at("10:00"))).toMatchObject({ expired: 1 });
    expect(await msgs("EXPIRED", id)).toHaveLength(1);
  });

  it("uses the gym's own number of days before", async () => {
    await db().whatsAppTemplate.update({ where: { gymId_kind: { gymId: w.gymA.id, kind: "EXPIRING" } }, data: { daysBefore: 5 } });
    const in3 = await newMember();
    await membershipEnding(in3, addDays(today(), 3));
    const in5 = await newMember();
    await membershipEnding(in5, addDays(today(), 5));
    await queueDailyReminders(db(), w.gymA.id, at("10:00"));
    expect((await msgs("EXPIRING")).map((m) => m.memberId)).toEqual([in5]);
  });

  it("cancels a waiting reminder when the member renews", async () => {
    const id = await newMember();
    const end = addDays(today(), 3);
    await membershipEnding(id, end);
    await queueDailyReminders(db(), w.gymA.id, at("10:00"));
    await sellMembership(owner, sale(id, addDays(end, 1)), meta);
    expect((await msgs("EXPIRING", id))[0]).toMatchObject({ status: "CANCELLED", statusReason: "renewed" });
  });

  it("cancels a waiting reminder when the membership's invoice is voided", async () => {
    const id = await newMember();
    const { invoiceId, membershipId } = await sellMembership(owner, sale(id), meta);
    await db().membership.update({ where: { id: membershipId }, data: { endDate: fromDateString(addDays(today(), 3)) } });
    await queueDailyReminders(db(), w.gymA.id, at("10:00"));
    expect((await msgs("EXPIRING", id))[0].dedupeKey).toContain(membershipId);
    await voidInvoice(owner, invoiceId, "Sold by mistake", meta);
    expect((await msgs("EXPIRING", id))[0].status).toBe("CANCELLED");
  });
});

describe("consent", () => {
  it("switching a member off cancels their waiting messages, and switching on clears the opt-out", async () => {
    const id = await newMember();
    await setConsent(owner, { memberId: id, optIn: false });
    expect((await msgs("WELCOME", id))[0].status).toBe("CANCELLED");
    expect(await db().member.findUniqueOrThrow({ where: { id } })).toMatchObject({ whatsappOptIn: false, whatsappOptOutSource: "STAFF" });
    await setConsent(owner, { memberId: id, optIn: true });
    expect(await db().member.findUniqueOrThrow({ where: { id } })).toMatchObject({ whatsappOptIn: true, whatsappOptOutAt: null, whatsappOptInSource: "STAFF" });
  });

  it("marks all current members as agreed, except anyone who said STOP", async () => {
    const a = await newMember(false);
    const stop = await newMember(false);
    await db().member.update({ where: { id: stop }, data: { whatsappOptOutAt: new Date(), whatsappOptOutSource: "STOP_REPLY" } });
    await expect(bulkConsent(desk, true)).rejects.toThrow(ForbiddenError);
    const before = await db().member.count({ where: { gymId: w.gymA.id, deletedAt: null, prospect: false, whatsappOptIn: false, whatsappOptOutAt: null } });
    expect(await bulkConsent(owner, true)).toEqual({ updated: before });
    expect((await db().member.findUniqueOrThrow({ where: { id: a } })).whatsappOptInSource).toBe("BULK");
    expect((await db().member.findUniqueOrThrow({ where: { id: stop } })).whatsappOptIn).toBe(false);
    expect(await db().auditLog.count({ where: { action: "whatsapp.bulk_consent" } })).toBe(1);
  });
});

describe("lead messages (follow-ups part 2)", () => {
  const T = () => at("12:00", addDays(today(), 1));
  let leadN = 0;

  beforeEach(async () => {
    const c = await db().whatsAppConnection.findUniqueOrThrow({ where: { gymId: w.gymA.id } });
    await db().whatsAppConnection.update({ where: { id: c.id }, data: { tokenEnc: whatsappCrypto(w.gymA.id, c.id).encToken("business-token") } });
    for (const kind of WA_LEAD_KINDS) {
      await db().whatsAppTemplate.create({ data: { gymId: w.gymA.id, kind, enabled: true, enabledAt: new Date(Date.now() - 7 * DAY), liveName: `gp_${kind.toLowerCase()}_1`, liveBody: WA_DEFAULT_BODY[kind], liveVersion: 1 } });
    }
  });

  /** An agreed lead whose enquiry sequence is running (set directly; the planner step starts it in real use). */
  async function agreedLead(over: Partial<{ phone: string; whatsappUpdatesAt: Date | null; waOptOutAt: Date | null; stage: "NEW" | "TRIAL_BOOKED" }> = {}) {
    const phone = over.phone ?? nextPhone();
    const id = `lead${++leadN}x${Date.now()}`;
    return db().lead.create({
      data: {
        id,
        gymId: w.gymA.id,
        firstName: "Kavya",
        lastName: "R",
        phoneEnc: leadCrypto(w.gymA.id, id).encPhone(normalisePhone(phone)!),
        phoneBlindIndex: phoneBlindIndex(w.gymA.id, normalisePhone(phone))!,
        source: "WALK_IN",
        stage: over.stage ?? "NEW",
        whatsappUpdates: over.whatsappUpdatesAt !== null,
        whatsappUpdatesAt: over.whatsappUpdatesAt === undefined ? new Date(Date.now() - 60_000) : over.whatsappUpdatesAt,
        whatsappUpdatesSource: over.whatsappUpdatesAt === null ? null : "STAFF",
        waOptOutAt: over.waOptOutAt ?? null,
        autoStatus: "RUNNING",
        autoStartedAt: new Date(),
      },
    });
  }
  const queueLead = (leadId: string, kind: WaLeadKind, key: string, now = T()) =>
    db().$transaction((tx) => queueLeadMessage(tx, w.gymA.id, { leadId, kind, dedupeKey: key, notAfter: new Date(now.getTime() + DAY), now }));

  it("a lead message is queued with the lead's name and sent to the lead's phone", async () => {
    const phone = nextPhone();
    const lead = await agreedLead({ phone });
    expect(await queueLead(lead.id, "LEAD_FIRST", `lead-first:${lead.id}`)).toBe("queued");
    const [m] = await msgs("LEAD_FIRST");
    expect(m).toMatchObject({ leadId: lead.id, memberId: null, status: "QUEUED" });
    expect(messageCrypto(w.gymA.id, m.id).decParams(m.paramsEnc)).toEqual({ name: "Kavya", gym: "Iron Temple" });

    const graph = new FakeWhatsAppGraph();
    await sendDue(db(), graph, T());
    expect(graph.sent).toHaveLength(1);
    expect(graph.sent[0]).toMatchObject({ to: normalisePhone(phone)!.slice(1), name: "gp_lead_first_1" });
    expect((await msgs("LEAD_FIRST"))[0].status).toBe("SENT");
    expect(await db().leadActivity.findMany({ where: { leadId: lead.id } })).toMatchObject([{ kind: "WHATSAPP_AUTO", automatic: true, body: "WhatsApp sent automatically: First reply" }]);
  });

  it("a queued reminder is cancelled at send time after the sequence stopped", async () => {
    const lead = await agreedLead();
    await queueLead(lead.id, "LEAD_REMINDER_1", `lead-r1:${lead.id}`);
    await db().lead.update({ where: { id: lead.id }, data: { autoStatus: "STOPPED", autoEndReason: "REPLIED" } });
    const graph = new FakeWhatsAppGraph();
    await sendDue(db(), graph, T());
    expect(graph.sent).toHaveLength(0);
    expect((await msgs("LEAD_REMINDER_1"))[0]).toMatchObject({ status: "CANCELLED", statusReason: "sequence_over" });
  });

  it("a lead who never agreed, or replied STOP later, or whose number STOPped as a member, is skipped", async () => {
    const never = await agreedLead({ whatsappUpdatesAt: null });
    expect(await queueLead(never.id, "LEAD_FIRST", `lead-first:${never.id}`)).toBe("skipped");
    const stopped = await agreedLead({ waOptOutAt: new Date() });
    expect(await queueLead(stopped.id, "LEAD_FIRST", `lead-first:${stopped.id}`)).toBe("skipped");
    const phone = nextPhone();
    const asMember = await agreedLead({ phone });
    await db().member.create({
      data: { gymId: w.gymA.id, memberNumber: 900 + leadN, firstName: "Kavya", lastName: "R", checkInCode: `KR${900 + leadN}`, phoneBlindIndex: phoneBlindIndex(w.gymA.id, normalisePhone(phone))!, whatsappOptOutAt: new Date() },
    });
    expect(await queueLead(asMember.id, "LEAD_FIRST", `lead-first:${asMember.id}`)).toBe("skipped");
    // A fresh tick after an old STOP counts.
    const again = await agreedLead({ waOptOutAt: new Date(Date.now() - DAY) });
    expect(await queueLead(again.id, "LEAD_FIRST", `lead-first:${again.id}`)).toBe("queued");
  });

  it("Trial booked carries the trial's start date", async () => {
    const lead = await agreedLead();
    const start = addDays(today(), 2);
    const { membershipId } = await bookTrial(desk, { leadId: lead.id, startDate: start, managerOverride: false }, meta);
    expect(await queueLead(lead.id, "TRIAL_BOOKED", `trial-booked:${membershipId}`, new Date())).toBe("queued");
    const [m] = await msgs("TRIAL_BOOKED");
    expect(messageCrypto(w.gymA.id, m.id).decParams(m.paramsEnc)).toEqual({ name: "Kavya", gym: "Iron Temple", date: formatDate(start, TZ) });
  });
});
