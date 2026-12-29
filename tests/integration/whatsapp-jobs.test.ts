import { createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, localDate, localDateTime, type DateString } from "@/domain/dates";
import { WA_KINDS, type WaKind } from "@/domain/whatsapp";
import { memberSchema } from "@/lib/validation/members";
import { UnauthenticatedError, ValidationError } from "@/server/errors";
import { createMember } from "@/server/services/members/commands";
import { runWhatsAppJobs } from "@/server/services/whatsapp/jobs";
import { queueMessage } from "@/server/services/whatsapp/queue";
import { sendDue } from "@/server/services/whatsapp/send";
import { messageCrypto, whatsappCrypto } from "@/server/services/whatsapp/shared";
import { refreshUsage, syncUsage, usageView } from "@/server/services/whatsapp/usage";
import { WhatsAppApiError } from "@/server/whatsapp/graph";
import { processWebhookEvents, storeWhatsAppWebhook } from "@/server/services/whatsapp/webhook";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { FakeWhatsAppGraph } from "../support/fake-whatsapp";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Sending, Meta's updates, number health and usage (design: "Sending", "Webhook", "Usage"). */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const DAY = 86_400_000;
const SECRET = "test-meta-app-secret-000000000001";
const PHONE_A = "5550002";
const PHONE_B = "5550012";
let w: World;
let ownerA: TenantContext;
let ownerB: TenantContext;
let graph: FakeWhatsAppGraph;
let phoneN = 200;
const conn = { A: "", B: "" };
const u = (x: { id: string; name: string; email: string }) => ({ ...x, isSuperAdmin: false });
const db = () => getOwnerDb();
const tomorrow = () => addDays(localDate(new Date(), TZ), 1);
const at = (hhmm: string, date: DateString = tomorrow()) => localDateTime(date, hhmm, TZ);
const T = () => at("12:00");
const plus = (d: Date, minutes: number) => new Date(d.getTime() + minutes * 60_000);
const sign = (raw: string) => `sha256=${createHmac("sha256", SECRET).update(raw).digest("hex")}`;

const memberIn = async (ctx: TenantContext, phone = `98200 ${String(++phoneN).padStart(5, "0")}`) =>
  (
    await createMember(
      ctx,
      memberSchema.parse({ firstName: "Arun", lastName: "M", email: "", phone, address: "", dateOfBirth: "", healthNotes: "", emergencyContact: { name: "", phone: "", relation: "" }, whatsappOptIn: false }),
      meta
    )
  ).id;
/** A member who agreed, without the automatic welcome (each test queues what it needs). */
async function optedIn(ctx: TenantContext, phone?: string) {
  const id = await memberIn(ctx, phone);
  await db().member.update({ where: { id }, data: { whatsappOptIn: true } });
  return id;
}
const queue = (gymId: string, memberId: string, kind: WaKind, key: string, now: Date, values: Record<string, string> = {}) =>
  db().$transaction((tx) => queueMessage(tx, gymId, { memberId, kind, dedupeKey: key, values, now }));
const rows = (gymId: string) => db().whatsAppMessage.findMany({ where: { gymId }, orderBy: { createdAt: "asc" } });
const connRow = (gymId: string) => db().whatsAppConnection.findUniqueOrThrow({ where: { gymId } });

async function setUpGym(gymId: string, phoneNumberId: string, wabaId: string) {
  const id = `conn${phoneNumberId}`;
  await db().whatsAppConnection.create({
    data: { id, gymId, wabaId, phoneNumberId, displayPhone: "+91 98765 43210", verifiedName: "Gym", connectedById: gymId === w.gymA.id ? w.staff.ownerA.id : w.staff.ownerB.id, tokenEnc: whatsappCrypto(gymId, id).encToken("business-token"), currency: "INR" },
  });
  for (const kind of ["WELCOME", "EXPIRING", "EXPIRED", "PAYMENT"] as const) {
    await db().whatsAppTemplate.create({ data: { gymId, kind, enabled: true, liveName: `gp_${kind.toLowerCase()}_1`, liveBody: "Hi {name}, from {gym}.", liveVersion: 1 } });
  }
  return id;
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  await db().platformPlan.updateMany({ data: { featureMarketing: true, maxMembers: 500 } });
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db().gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await db().gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - DAY), currentPeriodEnd: new Date(Date.now() + 30 * DAY) } });
    await db().gymCounter.createMany({ data: [{ gymId: g.id, key: "member", value: 1 }, { gymId: g.id, key: "invoice", value: 0 }] });
  }
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  ownerB = (await resolveTenant(u(w.users.ownerB), "gym-b"))!;
});

beforeEach(async () => {
  graph = new FakeWhatsAppGraph();
  await db().notification.deleteMany({});
  await db().whatsAppWebhookEvent.deleteMany({});
  await db().whatsAppUsageDaily.deleteMany({});
  await db().whatsAppMessage.deleteMany({});
  await db().whatsAppTemplate.deleteMany({});
  await db().whatsAppConnection.deleteMany({});
  conn.A = await setUpGym(w.gymA.id, PHONE_A, "5550001");
  conn.B = await setUpGym(w.gymB.id, PHONE_B, "5550011");
});

afterAll(disconnectAll);

describe("sending", () => {
  it("sends due messages with named details and keeps quiet hours", async () => {
    const ids = [await optedIn(ownerA), await optedIn(ownerA), await optedIn(ownerA)];
    for (const id of ids) await queue(w.gymA.id, id, "WELCOME", `welcome:${id}`, T());
    expect(await sendDue(db(), graph, T())).toMatchObject({ sent: 3 });
    expect(graph.sent).toHaveLength(3);
    expect(graph.sent[0]).toMatchObject({ phoneNumberId: PHONE_A, name: "gp_welcome_1", params: [{ name: "name", value: "Arun" }, { name: "gym", value: expect.any(String) }] });
    expect(graph.sent[0].to).toMatch(/^91\d{10}$/);
    const sent = await rows(w.gymA.id);
    expect(sent.every((m) => m.status === "SENT" && m.waMessageId?.startsWith("wamid."))).toBe(true);
    expect(messageCrypto(w.gymA.id, sent[0].id).decBody(sent[0].bodyEnc)).toMatch(/^Hi Arun, from /);

    const late = await optedIn(ownerA);
    await queue(w.gymA.id, late, "PAYMENT", "payment:late", at("22:00"), { amount: "₹10.00", paid_on: "1 Jan 2027" });
    await sendDue(db(), graph, at("22:00"));
    const waiting = (await rows(w.gymA.id)).find((m) => m.dedupeKey === "payment:late")!;
    expect(waiting.status).toBe("QUEUED");
    expect(waiting.nextTryAt).toEqual(at("08:00", addDays(tomorrow(), 1)));
    await sendDue(db(), graph, at("08:00", addDays(tomorrow(), 1)));
    expect((await rows(w.gymA.id)).find((m) => m.dedupeKey === "payment:late")!.status).toBe("SENT");
  });

  it("marks a send that never finished as failed and never sends it again", async () => {
    const id = await optedIn(ownerA);
    await queue(w.gymA.id, id, "WELCOME", "welcome:stale", T());
    await db().whatsAppMessage.updateMany({ data: { status: "SENDING", sendingAt: plus(T(), -11) } });
    await sendDue(db(), graph, T());
    expect((await rows(w.gymA.id))[0]).toMatchObject({ status: "FAILED", statusReason: "unknown_result" });
    expect(graph.sent).toHaveLength(0);
  });

  it("never resends a message when Meta's answer was lost", async () => {
    const id = await optedIn(ownerA);
    await queue(w.gymA.id, id, "WELCOME", "welcome:timeout", T());
    graph.failNext = new WhatsAppApiError("Meta didn't answer.", 0, null, null, true);
    graph.failOn = "sendTemplate";
    await sendDue(db(), graph, T());
    await sendDue(db(), graph, plus(T(), 5));
    expect(graph.calls.filter((c) => c === "sendTemplate")).toHaveLength(1);
    expect((await rows(w.gymA.id))[0]).toMatchObject({ status: "FAILED", statusReason: "unknown_result" });
  });

  it("one message that can't be prepared doesn't hold up the others", async () => {
    const [a, b] = [await optedIn(ownerA), await optedIn(ownerA)];
    await queue(w.gymA.id, a, "WELCOME", "welcome:bad", T());
    await queue(w.gymA.id, b, "WELCOME", "welcome:good", plus(T(), 1));
    await db().whatsAppMessage.updateMany({ where: { dedupeKey: "welcome:bad" }, data: { paramsEnc: "garbage" } });
    await sendDue(db(), graph, plus(T(), 1));
    const after = await rows(w.gymA.id);
    expect(after.find((m) => m.dedupeKey === "welcome:bad")).toMatchObject({ status: "FAILED", statusReason: "internal" });
    expect(after.find((m) => m.dedupeKey === "welcome:good")).toMatchObject({ status: "SENT" });
  });

  it("two runs at once never send the same message twice", async () => {
    for (let i = 0; i < 10; i++) {
      const id = await optedIn(ownerA);
      await queue(w.gymA.id, id, "WELCOME", `welcome:${id}`, T());
    }
    await Promise.all([sendDue(db(), graph, T()), sendDue(db(), graph, T())]);
    expect(graph.sent).toHaveLength(10);
    expect(new Set(graph.sent.map((s) => s.to)).size).toBe(10);
  });

  it("cancels a message whose client withdrew agreement after it was queued", async () => {
    const id = await optedIn(ownerA);
    await queue(w.gymA.id, id, "WELCOME", "welcome:x", T());
    await db().member.update({ where: { id }, data: { whatsappOptIn: false } });
    await sendDue(db(), graph, T());
    expect((await rows(w.gymA.id))[0]).toMatchObject({ status: "CANCELLED", statusReason: "no_consent" });
    expect(graph.sent).toHaveLength(0);
  });
});

describe("Meta's errors", () => {
  it("pauses a gym that needs to pay, keeps its messages, tells its owner once, and resumes", async () => {
    for (let i = 0; i < 3; i++) {
      const id = await optedIn(ownerA);
      await queue(w.gymA.id, id, "WELCOME", `welcome:${id}`, T());
    }
    const b = await optedIn(ownerB);
    await queue(w.gymB.id, b, "WELCOME", "welcome:b", T());
    graph.failNext = FakeWhatsAppGraph.error(131042);
    graph.failOn = "sendTemplate";
    await sendDue(db(), graph, T());
    expect((await connRow(w.gymA.id)).status).toBe("PAYMENT_NEEDED");
    expect((await rows(w.gymA.id)).map((m) => m.status)).toEqual(["QUEUED", "QUEUED", "QUEUED"]);
    expect((await rows(w.gymB.id))[0].status).toBe("SENT");
    expect(await db().notification.count({ where: { type: "WHATSAPP_ATTENTION", recipientUserId: w.users.ownerA.id } })).toBe(1);
    expect(await db().notification.count({ where: { type: "WHATSAPP_ATTENTION", recipientUserId: w.users.deskA.id } })).toBe(0);

    await sendDue(db(), graph, plus(T(), 10));
    expect(graph.sent).toHaveLength(1);
    await sendDue(db(), graph, plus(T(), 31));
    expect(graph.sent).toHaveLength(4);
    expect((await connRow(w.gymA.id)).status).toBe("CONNECTED");
    expect(await db().notification.count({ where: { type: "WHATSAPP_ATTENTION", recipientUserId: w.users.ownerA.id } })).toBe(1);
  });

  it("drops messages that waited too long", async () => {
    const id = await optedIn(ownerA);
    await queue(w.gymA.id, id, "WELCOME", "welcome:old", T());
    await sendDue(db(), graph, plus(T(), 49 * 60));
    expect((await rows(w.gymA.id))[0].status).toBe("EXPIRED");
    expect(graph.sent).toHaveLength(0);
  });

  it("stops on a sign-in error, fails a bad number for good, and retries a rate limit in a minute", async () => {
    const ids = [await optedIn(ownerA), await optedIn(ownerA)];
    for (const id of ids) await queue(w.gymA.id, id, "WELCOME", `welcome:${id}`, T());
    graph.failNext = FakeWhatsAppGraph.error(190, 401);
    graph.failOn = "sendTemplate";
    await sendDue(db(), graph, T());
    expect((await connRow(w.gymA.id)).status).toBe("NEEDS_RECONNECT");
    expect(graph.sent).toHaveLength(0);
    expect((await rows(w.gymA.id)).map((m) => m.status)).toEqual(["QUEUED", "QUEUED"]);

    await db().whatsAppConnection.update({ where: { gymId: w.gymA.id }, data: { status: "CONNECTED" } });
    graph.failNext = FakeWhatsAppGraph.error(131026);
    graph.failOn = "sendTemplate";
    await sendDue(db(), graph, T());
    const after = await rows(w.gymA.id);
    expect(after.find((m) => m.status === "FAILED")).toMatchObject({ errorCode: 131026 });
    expect(after.filter((m) => m.status === "SENT")).toHaveLength(1);

    const id = await optedIn(ownerA);
    await queue(w.gymA.id, id, "WELCOME", "welcome:rate", T());
    graph.failNext = FakeWhatsAppGraph.error(130429, 429);
    graph.failOn = "sendTemplate";
    await sendDue(db(), graph, T());
    const rate = (await rows(w.gymA.id)).find((m) => m.dedupeKey === "welcome:rate")!;
    expect(rate.status).toBe("QUEUED");
    expect(rate.nextTryAt).toEqual(plus(T(), 1));
  });
});

describe("webhook", () => {
  const statusBody = (phoneNumberId: string, statuses: object[], messages: object[] = []) =>
    JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "5550001", changes: [{ field: "messages", value: { metadata: { phone_number_id: phoneNumberId }, statuses, messages } }] }] });
  const deliver = async (raw: string) => {
    const n = await storeWhatsAppWebhook(raw, sign(raw));
    await processWebhookEvents(db(), graph, T());
    return n;
  };

  it("moves a message forward (sent → delivered → read), never backwards, and records failures", async () => {
    const [a, b] = [await optedIn(ownerA), await optedIn(ownerA)];
    await queue(w.gymA.id, a, "WELCOME", "welcome:a", T());
    await queue(w.gymA.id, b, "WELCOME", "welcome:b", T());
    await sendDue(db(), graph, T());
    const [ma, mb] = await rows(w.gymA.id);
    const ts = String(Math.floor(T().getTime() / 1000));
    await deliver(statusBody(PHONE_A, [{ id: ma.waMessageId, status: "delivered", timestamp: ts }]));
    await deliver(statusBody(PHONE_A, [{ id: ma.waMessageId, status: "read", timestamp: ts }]));
    await deliver(statusBody(PHONE_A, [{ id: ma.waMessageId, status: "sent", timestamp: ts }]));
    await deliver(statusBody(PHONE_A, [{ id: mb.waMessageId, status: "failed", timestamp: ts, errors: [{ code: 131026, title: "Message undeliverable" }] }]));
    const [ra, rb] = await rows(w.gymA.id);
    expect(ra).toMatchObject({ status: "READ" });
    expect(ra.readAt).not.toBeNull();
    expect(rb).toMatchObject({ status: "FAILED", errorCode: 131026 });
  });

  it("refuses unsigned bodies and ignores numbers it doesn't know", async () => {
    const raw = statusBody(PHONE_A, [{ id: "wamid.x", status: "read" }]);
    await expect(storeWhatsAppWebhook(raw, "sha256=00")).rejects.toThrow(UnauthenticatedError);
    const unknown = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "999", changes: [{ field: "messages", value: { metadata: { phone_number_id: "999" }, statuses: [] } }] }] });
    expect(await storeWhatsAppWebhook(unknown, sign(unknown))).toBe(0);
    expect(await db().whatsAppWebhookEvent.count()).toBe(0);
  });

  it("switches off everyone with the phone number that replied STOP, and cancels what was waiting", async () => {
    const phone = "98300 00001";
    const [x, y] = [await optedIn(ownerA, phone), await optedIn(ownerA, phone)];
    await queue(w.gymA.id, x, "WELCOME", "welcome:x", T());
    await deliver(statusBody(PHONE_A, [], [{ from: "919830000001", type: "text", text: { body: " Stop " } }]));
    for (const id of [x, y]) expect(await db().member.findUniqueOrThrow({ where: { id } })).toMatchObject({ whatsappOptIn: false, whatsappOptOutSource: "STOP_REPLY" });
    expect((await rows(w.gymA.id))[0]).toMatchObject({ status: "CANCELLED", statusReason: "opted_out" });
  });

  it("keeps no message text or client numbers from Meta's updates", async () => {
    const id = await optedIn(ownerA);
    await queue(w.gymA.id, id, "WELCOME", "welcome:p", T());
    await sendDue(db(), graph, T());
    const [m] = await rows(w.gymA.id);
    const value = {
      metadata: { phone_number_id: PHONE_A },
      contacts: [{ wa_id: "919811111111", profile: { name: "Ravi Kumar" } }],
      statuses: [{ id: m.waMessageId, status: "delivered", timestamp: "1700000000", recipient_id: "919811111111" }],
      messages: [{ from: "919811111111", type: "text", text: { body: "See you at six" } }],
    };
    const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "5550001", changes: [{ field: "messages", value }] }] });
    await storeWhatsAppWebhook(raw, sign(raw));
    const stored = JSON.stringify((await db().whatsAppWebhookEvent.findFirstOrThrow()).payload);
    // The text and the name are never stored; the sender's number waits only until it is handled (lead replies).
    for (const secret of ["See you", "Ravi"]) expect(stored).not.toContain(secret);
    await processWebhookEvents(db(), graph, T());
    expect((await rows(w.gymA.id))[0].status).toBe("DELIVERED");
    expect((await db().whatsAppWebhookEvent.findFirstOrThrow()).payload).toEqual({});

    await db().whatsAppWebhookEvent.deleteMany({});
    const chat = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "5550001", changes: [{ field: "messages", value: { metadata: { phone_number_id: PHONE_A }, messages: [{ from: "919811111111", type: "text", text: { body: "Hello" } }] } }] }] });
    expect(await storeWhatsAppWebhook(chat, sign(chat))).toBe(1);
    expect(JSON.stringify((await db().whatsAppWebhookEvent.findFirstOrThrow()).payload)).not.toContain("Hello");
    await processWebhookEvents(db(), graph, T());
    expect(JSON.stringify(await db().whatsAppWebhookEvent.findMany({ select: { payload: true } }))).not.toContain("919811111111");
  });

  it("tells owners when Meta pauses wording, and stops using wording Meta no longer has", async () => {
    const paused = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "5550001", changes: [{ field: "message_template_status_update", value: { event: "PAUSED", message_template_name: "gp_welcome_1" } }] }] });
    await deliver(paused);
    expect((await db().whatsAppTemplate.findUniqueOrThrow({ where: { gymId_kind: { gymId: w.gymA.id, kind: "WELCOME" } } })).liveBlocked).toBe(true);
    expect(await db().notification.count({ where: { type: "WHATSAPP_ATTENTION", recipientUserId: w.users.ownerA.id } })).toBe(1);

    const id = await optedIn(ownerA);
    await queue(w.gymA.id, id, "PAYMENT", "payment:gone", T(), { amount: "₹10.00", paid_on: "1 Jan 2027" });
    graph.failNext = FakeWhatsAppGraph.error(132001);
    graph.failOn = "sendTemplate";
    await sendDue(db(), graph, T());
    expect((await rows(w.gymA.id)).find((m) => m.dedupeKey === "payment:gone")).toMatchObject({ status: "FAILED", statusReason: "template" });
    expect((await db().whatsAppTemplate.findUniqueOrThrow({ where: { gymId_kind: { gymId: w.gymA.id, kind: "PAYMENT" } } })).liveBlocked).toBe(true);
    expect(await db().notification.count({ where: { type: "WHATSAPP_ATTENTION", recipientUserId: w.users.ownerA.id } })).toBe(2);
  });

  it("makes approved wording live from Meta's template update", async () => {
    await db().whatsAppTemplate.update({ where: { gymId_kind: { gymId: w.gymA.id, kind: "WELCOME" } }, data: { pendingName: "gp_welcome_2", pendingBody: "Welcome, {name}!", pendingStatus: "PENDING" } });
    const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "5550001", changes: [{ field: "message_template_status_update", value: { event: "APPROVED", message_template_name: "gp_welcome_2" } }] }] });
    expect(await deliver(raw)).toBe(1);
    expect(await db().whatsAppTemplate.findUniqueOrThrow({ where: { gymId_kind: { gymId: w.gymA.id, kind: "WELCOME" } } })).toMatchObject({ liveName: "gp_welcome_2", liveBody: "Welcome, {name}!", pendingName: null });
  });
});

describe("usage", () => {
  it("stores Meta's daily cost, replaces it on the next sync, limits refreshes and counts messages per kind", async () => {
    const d1 = localDate(T(), TZ);
    const d0 = addDays(d1, -1);
    graph.pricingRows = [
      { date: d0, category: "UTILITY", volume: 3, cost: 0.345 },
      { date: d1, category: "UTILITY", volume: 2, cost: 0.23 },
    ];
    const c = { id: conn.A, gymId: w.gymA.id, wabaId: "5550001", token: "business-token", currency: "INR" };
    expect(await syncUsage((fn) => fn(db()), graph, c, T())).toBe(2);
    graph.pricingRows = [{ date: d1, category: "UTILITY", volume: 5, cost: 0.6 }];
    await syncUsage((fn) => fn(db()), graph, c, T());
    expect(await db().whatsAppUsageDaily.findMany({ where: { gymId: w.gymA.id } })).toEqual([expect.objectContaining({ volume: 5, costMinor: 60 })]);

    const now = new Date();
    await refreshUsage(ownerA, graph, now);
    await expect(refreshUsage(ownerA, graph, plus(now, 5))).rejects.toThrow(ValidationError);

    const id = await optedIn(ownerA);
    await queue(w.gymA.id, id, "WELCOME", "welcome:u", now);
    await db().whatsAppMessage.updateMany({ where: { gymId: w.gymA.id }, data: { status: "READ" } });
    const v = await usageView(ownerA, "this", now);
    expect(v.byKind.find((k) => k.kind === "WELCOME")).toEqual({ kind: "WELCOME", sent: 1, delivered: 1, read: 1, failed: 0 });
  });
});

describe("the jobs worker", () => {
  it("deletes Meta's updates after 30 days", async () => {
    await db().whatsAppWebhookEvent.create({ data: { gymId: w.gymA.id, field: "messages", payload: {}, status: "DONE", receivedAt: new Date(Date.now() - 31 * DAY) } });
    await db().whatsAppWebhookEvent.create({ data: { gymId: w.gymA.id, field: "messages", payload: {}, status: "DONE", receivedAt: new Date(Date.now() - DAY) } });
    await runWhatsAppJobs(db(), graph, new Date());
    expect(await db().whatsAppWebhookEvent.count()).toBe(1);
  });

  it("sends a gym's new messages (the lead ones) to Meta once, switched off", async () => {
    await runWhatsAppJobs(db(), graph, new Date());
    expect(await db().whatsAppTemplate.count({ where: { gymId: w.gymA.id } })).toBe(WA_KINDS.length);
    expect(await db().whatsAppTemplate.findUniqueOrThrow({ where: { gymId_kind: { gymId: w.gymA.id, kind: "LEAD_FIRST" } } })).toMatchObject({ enabled: false, pendingName: "gp_lead_first_1" });
    const created = graph.calls.filter((c) => c === "createTemplate").length;
    await runWhatsAppJobs(db(), graph, new Date());
    expect(graph.calls.filter((c) => c === "createTemplate").length).toBe(created);
  });

  it("skips a gym whose plan no longer includes marketing", async () => {
    const id = await optedIn(ownerA);
    await queue(w.gymA.id, id, "WELCOME", "welcome:plan", new Date());
    await db().platformPlan.updateMany({ data: { featureMarketing: false } });
    try {
      await runWhatsAppJobs(db(), graph, new Date(Math.max(Date.now(), at("12:00", localDate(new Date(), TZ)).getTime())));
      expect(graph.sent).toHaveLength(0);
    } finally {
      await db().platformPlan.updateMany({ data: { featureMarketing: true } });
    }
  });
});
