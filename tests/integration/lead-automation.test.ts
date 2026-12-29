import { createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, localDate, localDateTime, type DateString } from "@/domain/dates";
import { normalisePhone } from "@/domain/phone";
import { WA_LEAD_KINDS, WA_MEMBER_KINDS, type WaLeadKind } from "@/domain/whatsapp";
import { joinFormSchema, leadInputSchema } from "@/lib/validation/marketing";
import { phoneBlindIndex } from "@/server/crypto";
import { submitJoinForm } from "@/server/services/marketing/join-form";
import { createLead } from "@/server/services/marketing/leads";
import { getLead, leadFormOptions } from "@/server/services/marketing/queries";
import { leadCrypto } from "@/server/services/marketing/shared";
import { bookTrial } from "@/server/services/marketing/trial";
import { runWhatsAppJobs } from "@/server/services/whatsapp/jobs";
import { runLeadAutomation } from "@/server/services/whatsapp/lead-automation";
import { whatsappCrypto } from "@/server/services/whatsapp/shared";
import { processWebhookEvents, storeWhatsAppWebhook } from "@/server/services/whatsapp/webhook";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { FakeWhatsAppGraph } from "../support/fake-whatsapp";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** The jobs step that runs the automatic lead messages (docs/superpowers/specs/2026-12-29-lead-follow-ups-part-2-design.md). */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const DAY = 86_400_000;
let w: World;
let desk: TenantContext;
let phoneN = 300;
let ipN = 0;
const u = (x: { id: string; name: string; email: string }) => ({ ...x, isSuperAdmin: false });
const db = () => getOwnerDb();
const today = () => localDate(new Date(), TZ);
const at = (date: DateString, hhmm: string) => localDateTime(date, hhmm, TZ);
const nextPhone = () => `98300 ${String(++phoneN).padStart(5, "0")}`;
const run = (now: Date) => runLeadAutomation(db(), w.gymA.id, now);
const rows = (leadId: string) => db().whatsAppMessage.findMany({ where: { leadId }, orderBy: { createdAt: "asc" } });
const leadRow = (id: string) => db().lead.findUniqueOrThrow({ where: { id } });

/** A lead made directly, as Add enquiry or the planner would leave it. */
async function lead(over: Record<string, unknown> = {}) {
  const phone = normalisePhone((over.phone as string | undefined) ?? nextPhone())!;
  delete over.phone;
  const id = `ld${++phoneN}${Date.now()}`;
  return db().lead.create({
    data: {
      id,
      gymId: w.gymA.id,
      firstName: "Kavya",
      lastName: "R",
      phoneEnc: leadCrypto(w.gymA.id, id).encPhone(phone),
      phoneBlindIndex: phoneBlindIndex(w.gymA.id, phone)!,
      source: "WALK_IN",
      whatsappUpdates: true,
      whatsappUpdatesAt: new Date(Date.now() - 60_000),
      whatsappUpdatesSource: "STAFF",
      ...over,
    } as never,
  });
}

/** An outbox row for a lead, in any state. */
const message = (leadId: string, kind: WaLeadKind, dedupeKey: string, when: Date, status: "SENT" | "QUEUED" | "FAILED" = "SENT", errorCode: number | null = null) =>
  db().whatsAppMessage.create({ data: { gymId: w.gymA.id, leadId, kind, dedupeKey, paramsEnc: "x", status, sentAt: status === "SENT" ? when : null, errorCode, createdAt: when, nextTryAt: when, notAfter: new Date(when.getTime() + DAY) } });

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  await db().platformPlan.updateMany({ data: { featureMarketing: true, maxMembers: 500 } });
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ, joinFormEnabled: true, name: "Iron Temple" } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - DAY), currentPeriodEnd: new Date(Date.now() + 30 * DAY) } });
  await db().gymCounter.createMany({ data: [{ gymId: w.gymA.id, key: "member", value: 1 }, { gymId: w.gymA.id, key: "invoice", value: 0 }] });
  await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Free trial", type: "TRIAL", priceMinor: 0, durationDays: 3 } });
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
});

beforeEach(async () => {
  await db().whatsAppMessage.deleteMany({});
  await db().leadActivity.deleteMany({});
  await db().lead.deleteMany({});
  await db().whatsAppTemplate.deleteMany({});
  await db().whatsAppConnection.deleteMany({});
  await db().rateLimitBucket.deleteMany({});
  const id = "connLA";
  await db().whatsAppConnection.create({
    data: { id, gymId: w.gymA.id, wabaId: "5550001", phoneNumberId: "5550002", displayPhone: "+91 98765 43210", verifiedName: "Iron Temple", connectedById: w.staff.ownerA.id, tokenEnc: whatsappCrypto(w.gymA.id, id).encToken("business-token") },
  });
  for (const kind of [...WA_MEMBER_KINDS, ...WA_LEAD_KINDS]) {
    await db().whatsAppTemplate.create({ data: { gymId: w.gymA.id, kind, enabled: true, enabledAt: new Date(Date.now() - 7 * DAY), liveName: `gp_${kind.toLowerCase()}_1`, liveBody: "Hi {name}, from {gym}.", liveVersion: 1 } });
  }
});

afterAll(disconnectAll);

describe("starting", () => {
  it("a join-form lead who agreed gets First reply on the next run, once", async () => {
    await submitJoinForm("gym-a", joinFormSchema.parse({ name: "Nisha Rao", phone: nextPhone(), consent: false, whatsappUpdates: true, website: "", src: "", c: "" }), { ip: `198.51.100.${++ipN}`, userAgent: "vitest" });
    const l = await db().lead.findFirstOrThrow({ where: { gymId: w.gymA.id, firstName: "Nisha" }, orderBy: { createdAt: "desc" } });
    expect(await run(new Date())).toMatchObject({ started: 1, queued: 1 });
    await run(new Date());
    expect((await rows(l.id)).map((r) => [r.kind, r.dedupeKey])).toEqual([["LEAD_FIRST", `lead-first:${l.id}`]]);
    expect(await leadRow(l.id)).toMatchObject({ autoStatus: "RUNNING", autoStartedAt: expect.any(Date) });
  });

  it("an Add enquiry lead who agreed starts too", async () => {
    const l = await lead();
    await run(new Date());
    expect((await leadRow(l.id)).autoStatus).toBe("RUNNING");
    expect(await rows(l.id)).toHaveLength(1);
  });

  it("a lead that agreed before the message was switched on never starts", async () => {
    await db().whatsAppTemplate.update({ where: { gymId_kind: { gymId: w.gymA.id, kind: "LEAD_FIRST" } }, data: { enabledAt: new Date() } });
    const l = await lead({ whatsappUpdatesAt: new Date(Date.now() - 3_600_000) });
    await run(new Date());
    expect((await leadRow(l.id)).autoStatus).toBeNull();
    expect(await rows(l.id)).toHaveLength(0);
  });

  it("enquiring again with the tick on an untouched lead starts it", async () => {
    const phone = nextPhone();
    const l = await lead({ phone, whatsappUpdates: false, whatsappUpdatesAt: null, whatsappUpdatesSource: null });
    const r = await createLead(desk, leadInputSchema.parse({ firstName: "Kavya", lastName: "R", phone, source: "WALK_IN", whatsappAgreed: true }), meta);
    expect(r).toEqual({ leadId: l.id, existing: true });
    await run(new Date());
    expect((await leadRow(l.id)).autoStatus).toBe("RUNNING");
    expect(await rows(l.id)).toHaveLength(1);
  });

  it("a connection that needs reconnecting starts nothing and ends what is running", async () => {
    await db().whatsAppConnection.update({ where: { gymId: w.gymA.id }, data: { status: "NEEDS_RECONNECT" } });
    const fresh = await lead();
    const going = await lead({ autoStatus: "RUNNING", autoStartedAt: new Date(Date.now() - 3_600_000) });
    const first = await message(going.id, "LEAD_FIRST", `lead-first:${going.id}`, new Date(Date.now() - 3_600_000), "QUEUED");
    await run(new Date());
    expect((await leadRow(fresh.id)).autoStatus).toBeNull();
    expect(await leadRow(going.id)).toMatchObject({ autoStatus: "STOPPED", autoEndReason: "DISCONNECTED" });
    expect((await db().whatsAppMessage.findUniqueOrThrow({ where: { id: first.id } })).status).toBe("CANCELLED");
  });

  it("a number that had a First reply in the last 30 days doesn't start again", async () => {
    const phone = nextPhone();
    const old = await lead({ phone, stage: "LOST", lostReason: "NO_RESPONSE", autoStatus: "FINISHED" });
    await message(old.id, "LEAD_FIRST", `lead-first:${old.id}`, new Date(Date.now() - 10 * DAY));
    const again = await lead({ phone });
    await run(new Date());
    expect((await leadRow(again.id)).autoStatus).toBeNull();
  });
});

describe("the sequence", () => {
  const F = () => addDays(today(), -4);
  /** A sequence that started at 09:00 on F. */
  const running = (over: Record<string, unknown> = {}) => lead({ autoStatus: "RUNNING", autoStartedAt: at(F(), "09:00"), whatsappUpdatesAt: at(F(), "09:00"), ...over });

  it("day 4 sets the call task", async () => {
    const l = await running();
    await message(l.id, "LEAD_FIRST", `lead-first:${l.id}`, at(F(), "09:00"));
    await message(l.id, "LEAD_REMINDER_1", `lead-r1:${l.id}`, at(addDays(F(), 1), "10:00"));
    await message(l.id, "LEAD_REMINDER_2", `lead-r2:${l.id}`, at(addDays(F(), 3), "10:00"));
    const now = at(addDays(F(), 4), "10:05");
    expect(await run(now)).toMatchObject({ finished: 1 });
    expect(await leadRow(l.id)).toMatchObject({ autoStatus: "FINISHED", autoEndReason: "CALL_TASK", autoEndedAt: now, nextFollowUpAt: now, nextFollowUpNote: "No reply to 3 WhatsApp messages", followUpNotifiedAt: null });
    expect(await db().leadActivity.findFirst({ where: { leadId: l.id, kind: "FOLLOW_UP_SET" } })).toMatchObject({ automatic: true });
  });

  it("a staff follow-up is never replaced", async () => {
    const later = at(addDays(F(), 6), "11:00");
    const l = await running({ nextFollowUpAt: later, nextFollowUpNote: "Call after payday" });
    await message(l.id, "LEAD_FIRST", `lead-first:${l.id}`, at(F(), "09:00"));
    await run(at(addDays(F(), 4), "10:05"));
    expect(await leadRow(l.id)).toMatchObject({ autoStatus: "FINISHED", nextFollowUpAt: later, nextFollowUpNote: "Call after payday" });
  });

  it("booking a trial stops the reminders and queues Trial booked", async () => {
    const l = await running();
    await message(l.id, "LEAD_FIRST", `lead-first:${l.id}`, at(F(), "09:00"));
    const r1 = await message(l.id, "LEAD_REMINDER_1", `lead-r1:${l.id}`, new Date(), "QUEUED");
    const { membershipId } = await bookTrial(desk, { leadId: l.id, startDate: addDays(today(), 2), managerOverride: false }, meta);
    await run(new Date());
    expect(await leadRow(l.id)).toMatchObject({ autoStatus: "STOPPED", autoEndReason: "TRIAL_BOOKED" });
    expect((await db().whatsAppMessage.findUniqueOrThrow({ where: { id: r1.id } })).status).toBe("CANCELLED");
    expect((await rows(l.id)).filter((r) => r.kind === "TRIAL_BOOKED").map((r) => r.dedupeKey)).toEqual([`trial-booked:${membershipId}`]);
  });

  it("First reply not on WhatsApp sets the call", async () => {
    const l = await running();
    await message(l.id, "LEAD_FIRST", `lead-first:${l.id}`, at(F(), "09:00"), "FAILED", 131026);
    const now = at(F(), "09:05");
    await run(now);
    expect(await leadRow(l.id)).toMatchObject({ autoStatus: "STOPPED", autoEndReason: "NO_WHATSAPP", nextFollowUpAt: now, nextFollowUpNote: "WhatsApp didn't reach them — call them" });
  });
});

describe("replies", () => {
  const sign = (raw: string) => `sha256=${createHmac("sha256", "test-meta-app-secret-000000000001").update(raw).digest("hex")}`;
  const hook = (messages: object[]) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "5550001", changes: [{ field: "messages", value: { metadata: { phone_number_id: "5550002" }, messages } }] }] });
  const say = async (phone: string, body: string, when = new Date()) => {
    const raw = hook([{ from: normalisePhone(phone)!.slice(1), type: "text", timestamp: String(Math.floor(when.getTime() / 1000)), text: { body } }]);
    return storeWhatsAppWebhook(raw, sign(raw));
  };
  const process = (now = new Date()) => processWebhookEvents(db(), null, now);
  const sentFirst = (leadId: string) => message(leadId, "LEAD_FIRST", `lead-first:${leadId}`, new Date(Date.now() - 3_600_000));

  beforeEach(async () => {
    await db().whatsAppWebhookEvent.deleteMany({});
  });

  it("a reply is stored without its text, and the number is gone once handled", async () => {
    expect(await say(nextPhone(), "ok see you")).toBe(1);
    const stored = JSON.stringify((await db().whatsAppWebhookEvent.findFirstOrThrow()).payload);
    expect(stored).not.toContain("ok see you");
    expect(stored).not.toContain('"text"');
    await process();
    expect((await db().whatsAppWebhookEvent.findFirstOrThrow()).payload).toEqual({});
  });

  it("a reply stops the reminders and puts the lead on Follow-ups", async () => {
    const phone = nextPhone();
    const l = await lead({ phone, autoStatus: "RUNNING", autoStartedAt: new Date(Date.now() - 2 * 3_600_000) });
    await sentFirst(l.id);
    const r1 = await message(l.id, "LEAD_REMINDER_1", `lead-r1:${l.id}`, new Date(), "QUEUED");
    const said = new Date(Date.now() - 60_000);
    await say(phone, "yes please", said);
    const now = new Date();
    await process(now);
    expect(await leadRow(l.id)).toMatchObject({ autoStatus: "STOPPED", autoEndReason: "REPLIED", nextFollowUpAt: now, nextFollowUpNote: "Replied on WhatsApp", followUpNotifiedAt: null });
    expect((await leadRow(l.id)).waRepliedAt!.getTime()).toBe(Math.floor(said.getTime() / 1000) * 1000);
    expect((await db().whatsAppMessage.findUniqueOrThrow({ where: { id: r1.id } })).status).toBe("CANCELLED");
    expect(await db().leadActivity.findMany({ where: { leadId: l.id, kind: "WHATSAPP_REPLY" } })).toMatchObject([{ automatic: true, body: "Replied on WhatsApp" }]);
  });

  it("a second reply changes nothing", async () => {
    const phone = nextPhone();
    const l = await lead({ phone, autoStatus: "RUNNING", autoStartedAt: new Date(Date.now() - 2 * 3_600_000) });
    await sentFirst(l.id);
    await say(phone, "yes", new Date(Date.now() - 120_000));
    await process();
    const first = (await leadRow(l.id)).waRepliedAt;
    await say(phone, "hello?", new Date(Date.now() - 60_000));
    await process();
    expect((await leadRow(l.id)).waRepliedAt).toEqual(first);
    expect(await db().leadActivity.count({ where: { leadId: l.id, kind: "WHATSAPP_REPLY" } })).toBe(1);
  });

  it("trial messages keep going after a reply", async () => {
    const phone = nextPhone();
    const l = await lead({ phone, stage: "TRIAL_BOOKED" });
    await message(l.id, "TRIAL_BOOKED", "trial-booked:m1", new Date(Date.now() - 3_600_000));
    const tomorrow = await message(l.id, "TRIAL_TOMORROW", "trial-tomorrow:m1:2027-01-01", new Date(), "QUEUED");
    await say(phone, "ok thanks");
    await process();
    expect((await db().whatsAppMessage.findUniqueOrThrow({ where: { id: tomorrow.id } })).status).toBe("QUEUED");
    expect((await leadRow(l.id)).nextFollowUpNote).toBe("Replied on WhatsApp");
  });

  it("a reply that keeps failing doesn't keep the number", async () => {
    const phone = nextPhone();
    await say(phone, "hello");
    await db().whatsAppWebhookEvent.updateMany({ data: { attempts: 4 } });
    // The database read fails every time, so the event ends FAILED.
    const broken = new Proxy(db(), {
      get: (t, p) => (p === "whatsAppConnection" ? { findUnique: async () => Promise.reject(new Error("db down")) } : Reflect.get(t, p)),
    });
    await processWebhookEvents(broken as never, null, new Date());
    const e = await db().whatsAppWebhookEvent.findFirstOrThrow();
    expect(e.status).toBe("FAILED");
    expect(JSON.stringify(e.payload)).not.toContain(normalisePhone(phone)!.slice(1));
  });

  it("webhook fields GymPilot doesn't use are not stored", async () => {
    for (const field of ["smb_message_echoes", "history", "smb_app_state_sync"]) {
      const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "5550001", changes: [{ field, value: { metadata: { phone_number_id: "5550002" }, message_echoes: [{ from: "15550002", to: "919830012345", text: { body: "see you at 6" } }] } }] }] });
      expect(await storeWhatsAppWebhook(raw, sign(raw))).toBe(0);
    }
    expect(await db().whatsAppWebhookEvent.count()).toBe(0);
  });

  it("a reply from a number we never messaged is ignored", async () => {
    const phone = nextPhone();
    const l = await lead({ phone });
    await say(phone, "hi");
    await process();
    expect(await leadRow(l.id)).toMatchObject({ waRepliedAt: null, nextFollowUpAt: null });
    expect(await db().leadActivity.count({ where: { leadId: l.id } })).toBe(0);
  });

  it("STOP switches off the lead and the member with that phone", async () => {
    const phone = nextPhone();
    const l = await lead({ phone, autoStatus: "RUNNING", autoStartedAt: new Date() });
    const r1 = await message(l.id, "LEAD_REMINDER_1", `lead-r1:${l.id}`, new Date(), "QUEUED");
    const m = await db().member.create({
      data: { gymId: w.gymA.id, memberNumber: 700 + phoneN, firstName: "Kavya", lastName: "R", checkInCode: `KV${700 + phoneN}`, phoneBlindIndex: phoneBlindIndex(w.gymA.id, normalisePhone(phone))!, whatsappOptIn: true },
    });
    await say(phone, "STOP");
    await process();
    expect(await leadRow(l.id)).toMatchObject({ whatsappUpdates: false, waOptOutAt: expect.any(Date), autoStatus: "STOPPED", autoEndReason: "OPTED_OUT" });
    expect((await db().whatsAppMessage.findUniqueOrThrow({ where: { id: r1.id } })).status).toBe("CANCELLED");
    expect((await db().member.findUniqueOrThrow({ where: { id: m.id } })).whatsappOptIn).toBe(false);
  });
});

describe("the jobs worker", () => {
  it("starts and sends First reply in the same run", async () => {
    const now = at(addDays(today(), 1), "12:00");
    const l = await lead({ whatsappUpdatesAt: new Date(now.getTime() - 60_000) });
    const graph = new FakeWhatsAppGraph();
    const r = await runWhatsAppJobs(db(), graph, now);
    expect(r.leads).toMatchObject({ started: 1, queued: 1 });
    expect(graph.sent.map((s) => s.name)).toContain("gp_lead_first_1");
    expect((await rows(l.id))[0].status).toBe("SENT");
  });
});

describe("lead page", () => {
  it("the panel lists what's coming", async () => {
    const l = await lead({ autoStatus: "RUNNING", autoStartedAt: new Date(Date.now() - 60_000) });
    await message(l.id, "LEAD_FIRST", `lead-first:${l.id}`, new Date(Date.now() - 60_000));
    const v = (await getLead(desk, l.id)).automation;
    expect(v.upcoming.map((u) => u.label)).toEqual(["WhatsApp: Reminder 1", "WhatsApp: Reminder 2", "Call task: no reply to 3 WhatsApp messages"]);
    expect(v).toMatchObject({ agreement: { source: "STAFF", by: null }, oldTickOnly: false, blocked: null, stopped: null, canStop: true, canResume: false });
  });

  it("says why nothing is sent without an agreement, and marks an old join-page tick", async () => {
    const none = await lead({ whatsappUpdates: false, whatsappUpdatesAt: null, whatsappUpdatesSource: null });
    expect((await getLead(desk, none.id)).automation).toMatchObject({ agreement: null, oldTickOnly: false, blocked: "No WhatsApp agreement yet", upcoming: [] });
    const old = await lead({ whatsappUpdates: true, whatsappUpdatesAt: null, whatsappUpdatesSource: null });
    expect((await getLead(desk, old.id)).automation).toMatchObject({ agreement: null, oldTickOnly: true, blocked: "No WhatsApp agreement yet" });
  });

  it("shows who stopped it and offers Turn back on", async () => {
    const l = await lead({ autoStatus: "STOPPED", autoEndReason: "STAFF", autoOffAt: new Date(), autoOffById: w.staff.deskA.id, whatsappUpdatesById: w.staff.ownerA.id });
    expect((await getLead(desk, l.id)).automation).toMatchObject({
      agreement: { source: "STAFF", by: w.users.ownerA.name },
      stopped: { by: w.users.deskA.name },
      blocked: "Automatic messages are stopped for this lead",
      canStop: false,
      canResume: true,
    });
  });

  it("history shows how far an automatic message got", async () => {
    const l = await lead();
    const m = await message(l.id, "LEAD_FIRST", `lead-first:${l.id}`, new Date());
    await db().whatsAppMessage.update({ where: { id: m.id }, data: { status: "READ" } });
    await db().leadActivity.create({ data: { gymId: w.gymA.id, leadId: l.id, kind: "WHATSAPP_AUTO", automatic: true, body: "WhatsApp sent automatically: First reply", data: { kind: "LEAD_FIRST", messageId: m.id } } });
    expect((await getLead(desk, l.id)).activities.find((a) => a.kind === "WHATSAPP_AUTO")).toMatchObject({ waStatus: "READ" });
  });

  it("Add enquiry knows whether First reply goes out by itself", async () => {
    expect((await leadFormOptions(desk)).autoFirstReply).toBe(true);
    await db().whatsAppTemplate.update({ where: { gymId_kind: { gymId: w.gymA.id, kind: "LEAD_FIRST" } }, data: { liveName: null } });
    expect((await leadFormOptions(desk)).autoFirstReply).toBe(false);
    await db().whatsAppTemplate.update({ where: { gymId_kind: { gymId: w.gymA.id, kind: "LEAD_FIRST" } }, data: { liveName: "gp_lead_first_1" } });
    await db().whatsAppConnection.update({ where: { gymId: w.gymA.id }, data: { status: "DISCONNECTED" } });
    expect((await leadFormOptions(desk)).autoFirstReply).toBe(false);
  });
});
