import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { currentGymSchema, staffDashboardResponseSchema, staffFollowUpsResponseSchema } from "@fitcrm/shared/api/schemas";
import * as loginRoute from "@/app/api/mobile/v1/auth/login/route";
import * as selectGymRoute from "@/app/api/mobile/v1/auth/select-gym/route";
import * as gymRoute from "@/app/api/mobile/v1/gym/route";
import * as dashboardRoute from "@/app/api/mobile/v1/staff/dashboard/route";
import * as followUpsRoute from "@/app/api/mobile/v1/staff/follow-ups/route";
import * as outcomeRoute from "@/app/api/mobile/v1/staff/leads/[leadId]/outcome/route";
import * as whatsappRoute from "@/app/api/mobile/v1/staff/leads/[leadId]/whatsapp/route";
import { addDays, localDate, localDateTime } from "@/domain/dates";
import { leadInputSchema } from "@/lib/validation/marketing";
import { hashPassword } from "@/server/auth/password";
import { appDb } from "@/server/db/client";
import { createLead } from "@/server/services/marketing/leads";
import { resolveTenant } from "@/server/tenant/resolve";
import { createTwoGyms, type World } from "../support/fixtures";
import { callApi, device } from "../support/mobile-api";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Lead follow-ups over the mobile API: the list, saving a call's outcome, WhatsApp, the dashboard card and the app's flag. */

const PASSWORD = "Follow-Pass-2026";
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
const tomorrow = () => addDays(today(), 1);
const meta = { ip: "127.0.0.1", userAgent: "vitest" };
let w: World;
const tokens: Record<string, string> = {};
let leadId = "";

async function token(email: string, slug = "gym-a") {
  const login = await callApi<{ accessToken: string }>(loginRoute.POST, { body: { identifier: email, password: PASSWORD, device: device() } });
  const scoped = await callApi<{ accessToken: string }>(selectGymRoute.POST, { token: login.body.accessToken, body: { gymSlug: slug } });
  if (scoped.status !== 200) throw new Error(`select-gym ${scoped.status} ${JSON.stringify(scoped.body)}`);
  return scoped.body.accessToken;
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const plan = await db.platformPlan.findUniqueOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  const hash = await hashPassword(PASSWORD);
  await db.user.updateMany({ data: { passwordHash: hash } });
  const trainer = await db.user.create({ data: { email: "trainer@follow.test", name: "Trainer", passwordHash: hash } });
  await db.staffMember.create({ data: { gymId: w.gymA.id, userId: trainer.id, role: "TRAINER" } });
  const desk = (await resolveTenant({ ...w.users.deskA, isSuperAdmin: false }, "gym-a"))!;
  leadId = (await createLead(desk, leadInputSchema.parse({ firstName: "Arun", lastName: "Kumar", phone: "98765 43210", source: "WALK_IN", followUp: { dueAt: `${tomorrow()}T11:00`, note: "" } }), meta)).leadId;
  await db.lead.update({ where: { id: leadId }, data: { nextFollowUpAt: localDateTime(today(), "00:00", TZ) } });
  tokens.owner = await token(w.users.ownerA.email);
  tokens.desk = await token(w.users.deskA.email);
  tokens.trainer = await token("trainer@follow.test");
}, 60_000);

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("follow-ups over the mobile API", () => {
  it("the front desk lists follow-ups, saves an outcome and opens WhatsApp", async () => {
    const list = await callApi<{ scope: string; day: string; leads: { id: string; name: string; phone: string }[] }>(followUpsRoute.GET, { token: tokens.desk });
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ scope: "mine", day: "today", counts: { overdue: 0, today: 1, tomorrow: 0 } });
    expect(list.body.leads[0]).toMatchObject({ id: leadId, name: "Arun Kumar", phone: expect.stringContaining("98765") });
    const everyone = await callApi<{ scope: string }>(followUpsRoute.GET, { token: tokens.desk, query: { scope: "everyone", day: "tomorrow" } });
    expect(everyone.body).toMatchObject({ scope: "everyone", day: "tomorrow" });

    const saved = await callApi(outcomeRoute.POST, { token: tokens.desk, params: { leadId }, body: { outcome: "BUSY", dueAt: `${tomorrow()}T11:00`, note: "", fromCall: true } });
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ outcome: "BUSY", lost: false, trialStartDate: null, nextFollowUpAt: localDateTime(tomorrow(), "11:00", TZ).toISOString() });

    const wa = await callApi<{ waUrl: string }>(whatsappRoute.POST, { method: "POST", token: tokens.desk, params: { leadId } });
    expect(wa.status).toBe(200);
    expect(wa.body.waUrl).toMatch(/^https:\/\/wa\.me\/91/);
    expect(await getOwnerDb().leadActivity.count({ where: { leadId, kind: "WHATSAPP" } })).toBe(1);
  });

  it("refuses a bad outcome with the field that needs fixing", async () => {
    const r = await callApi<{ error: { code: string } }>(outcomeRoute.POST, { token: tokens.desk, params: { leadId }, body: { outcome: "NO_ANSWER", note: "" } });
    expect(r.status).toBe(422);
  });

  it("a trainer is refused; the flag and the dashboard follow the role and the plan", async () => {
    expect((await callApi(followUpsRoute.GET, { token: tokens.trainer })).status).toBe(403);
    expect((await callApi(outcomeRoute.POST, { token: tokens.trainer, params: { leadId }, body: { outcome: "NOT_INTERESTED" } })).status).toBe(403);
    expect((await callApi<{ followUps?: boolean }>(gymRoute.GET, { token: tokens.desk })).body.followUps).toBe(true);
    expect((await callApi<{ followUps?: boolean }>(gymRoute.GET, { token: tokens.trainer })).body.followUps).toBe(false);
    expect((await callApi<{ followUps: unknown }>(dashboardRoute.GET, { token: tokens.desk })).body.followUps).toMatchObject({ scope: "mine", toCall: expect.any(Number) });
    expect((await callApi<{ followUps: unknown }>(dashboardRoute.GET, { token: tokens.owner })).body.followUps).toMatchObject({ scope: "everyone" });

    const db = getOwnerDb();
    await db.platformPlan.update({ where: { code: "TEST" }, data: { featureMarketing: false } });
    try {
      expect((await callApi<{ followUps?: boolean }>(gymRoute.GET, { token: tokens.desk })).body.followUps).toBe(false);
      expect((await callApi<{ followUps: unknown }>(dashboardRoute.GET, { token: tokens.desk })).body.followUps).toBeNull();
      expect((await callApi(followUpsRoute.GET, { token: tokens.desk })).status).toBe(403);
    } finally {
      await db.platformPlan.update({ where: { code: "TEST" }, data: { featureMarketing: true } });
    }
  });

  it("a read-only gym lists but refuses saving and WhatsApp with the read-only message", async () => {
    const db = getOwnerDb();
    const before = await db.leadActivity.count({ where: { leadId } });
    await db.gymSubscription.updateMany({ where: { gymId: w.gymA.id }, data: { status: "EXPIRED" } });
    try {
      const desk = await token(w.users.deskA.email);
      expect((await callApi(followUpsRoute.GET, { token: desk })).status).toBe(200);
      const r = await callApi<{ error: { code: string } }>(outcomeRoute.POST, { token: desk, params: { leadId }, body: { outcome: "BUSY", dueAt: `${tomorrow()}T11:00`, note: "" } });
      expect([r.status, r.body.error.code]).toEqual([409, "read_only"]);
      expect((await callApi(whatsappRoute.POST, { method: "POST", token: desk, params: { leadId } })).status).toBe(409);
    } finally {
      await db.gymSubscription.updateMany({ where: { gymId: w.gymA.id }, data: { status: "ACTIVE" } });
    }
    expect(await db.leadActivity.count({ where: { leadId } })).toBe(before);
  });

  it("an older app's schemas still parse the new responses", async () => {
    const dashboard = (await callApi(dashboardRoute.GET, { token: tokens.desk })).body;
    const gym = (await callApi(gymRoute.GET, { token: tokens.desk })).body;
    expect(staffDashboardResponseSchema.safeParse(dashboard).success).toBe(true);
    expect(currentGymSchema.safeParse(gym).success).toBe(true);
    // What an app built before this change knows: the same schemas without the new keys.
    expect(staffDashboardResponseSchema.omit({ followUps: true }).safeParse(dashboard).success).toBe(true);
    expect(currentGymSchema.omit({ followUps: true }).safeParse(gym).success).toBe(true);
  });
});

describe("automatic WhatsApp on the follow-ups list (follow-ups part 2)", () => {
  type Card = { id: string; lastContact: unknown; autoWhatsApp?: { at: string; kind: string; step: number | null; of: number | null } | null; repliedAt?: string | null; canReadReplies?: boolean };
  const db = () => getOwnerDb();
  const HOUR = 3_600_000;
  let n = 0;
  /** A lead due today (so it is on Today's list), with the WhatsApp agreement. */
  async function dueLead(firstName: string) {
    const desk = (await resolveTenant({ ...w.users.deskA, isSuperAdmin: false }, "gym-a"))!;
    const phone = `98700 0000${++n}`;
    const { leadId: id } = await createLead(desk, leadInputSchema.parse({ firstName, lastName: "W", phone, source: "WALK_IN", whatsappAgreed: true, followUp: { dueAt: `${tomorrow()}T11:00`, note: "" } }), meta);
    await db().lead.update({ where: { id }, data: { nextFollowUpAt: localDateTime(today(), "00:01", TZ) } });
    return id;
  }
  const sent = (id: string, kind: string, key: string, at: Date) =>
    db().whatsAppMessage.create({ data: { gymId: w.gymA.id, leadId: id, kind: kind as never, dedupeKey: `${key}:${id}`, paramsEnc: "x", status: "SENT", sentAt: at, createdAt: at, nextTryAt: at, notAfter: new Date(at.getTime() + 24 * HOUR) } });
  const list = async (day = "today") => {
    const r = await callApi<{ leads: Card[] }>(followUpsRoute.GET, { token: tokens.desk, query: { scope: "everyone", day } });
    expect(r.status).toBe(200);
    expect(staffFollowUpsResponseSchema.safeParse(r.body).success).toBe(true);
    return r.body.leads;
  };

  beforeAll(async () => {
    // Reminder 2 is on and live, so a lead that had Reminder 1 has 3 messages in all; the gym reads replies.
    await db().whatsAppTemplate.create({ data: { gymId: w.gymA.id, kind: "LEAD_REMINDER_2", enabled: true, enabledAt: new Date(Date.now() - 7 * 24 * HOUR), liveName: "gp_lead_reminder_2_1" } });
    await db().whatsAppConnection.create({ data: { gymId: w.gymA.id, wabaId: "waba-fu", phoneNumberId: "pn-fu", displayPhone: "+91 90000 00000", verifiedName: "Gym A", coexistence: true, connectedById: w.staff.ownerA.id } });
  });

  it("lastContact ignores automatic activities", async () => {
    const id = await dueLead("Auto");
    await db().leadActivity.createMany({
      data: [
        { gymId: w.gymA.id, leadId: id, kind: "WHATSAPP_AUTO", automatic: true, body: "WhatsApp sent automatically: First reply" },
        { gymId: w.gymA.id, leadId: id, kind: "WHATSAPP", automatic: true, body: "Sent by the system" },
      ],
    });
    expect((await list()).find((l) => l.id === id)).toMatchObject({ lastContact: null, autoWhatsApp: null, repliedAt: null, canReadReplies: true });
  });

  it("the list says what WhatsApp sent and who replied", async () => {
    const id = await dueLead("Seq");
    await sent(id, "LEAD_FIRST", "lead-first", new Date(Date.now() - 3 * 24 * HOUR));
    const r1At = new Date(Date.now() - HOUR);
    await sent(id, "LEAD_REMINDER_1", "lead-r1", r1At);
    expect((await list()).find((l) => l.id === id)?.autoWhatsApp).toEqual({ at: r1At.toISOString(), kind: "LEAD_REMINDER_1", step: 2, of: 3 });
    await sent(id, "LEAD_REMINDER_2", "lead-r2", new Date(Date.now() - 60_000));
    expect((await list()).find((l) => l.id === id)?.autoWhatsApp).toMatchObject({ kind: "LEAD_REMINDER_2", step: 3, of: 3 });

    // A reply after the last outcome shows; a Talked saved after it hides it.
    const repliedAt = new Date(Date.now() - 30_000);
    await db().lead.update({ where: { id }, data: { waRepliedAt: repliedAt } });
    expect((await list()).find((l) => l.id === id)?.repliedAt).toBe(repliedAt.toISOString());
    const saved = await callApi(outcomeRoute.POST, { token: tokens.desk, params: { leadId: id }, body: { outcome: "TALKED", dueAt: `${tomorrow()}T11:00`, note: "", fromCall: true } });
    expect(saved.status).toBe(200);
    expect((await list("tomorrow")).find((l) => l.id === id)?.repliedAt).toBeNull();
  });

  it("a skipped reminder doesn't make it 3 of 2", async () => {
    // Reminder 1 is off in this gym: First reply then Reminder 2 is the 2nd of 2.
    const id = await dueLead("Skip");
    await sent(id, "LEAD_FIRST", "lead-first", new Date(Date.now() - 3 * 24 * HOUR));
    await sent(id, "LEAD_REMINDER_2", "lead-r2", new Date(Date.now() - HOUR));
    expect((await list()).find((l) => l.id === id)?.autoWhatsApp).toMatchObject({ kind: "LEAD_REMINDER_2", step: 2, of: 2 });
  });

  it("a trial message has no step", async () => {
    const id = await dueLead("Trial");
    await sent(id, "TRIAL_AFTER", "trial-after", new Date(Date.now() - HOUR));
    expect((await list()).find((l) => l.id === id)?.autoWhatsApp).toMatchObject({ kind: "TRIAL_AFTER", step: null, of: null });
  });

  it("the dashboard counts today's automatic messages and replies", async () => {
    await db().whatsAppMessage.deleteMany({ where: { gymId: w.gymA.id } });
    await db().lead.updateMany({ where: { gymId: w.gymA.id }, data: { waRepliedAt: null } });
    const a = await dueLead("Today1");
    const b = await dueLead("Today2");
    const yesterday = localDateTime(addDays(today(), -1), "12:00", TZ);
    await sent(a, "LEAD_FIRST", "lead-first", new Date());
    await sent(b, "LEAD_FIRST", "lead-first", new Date());
    await sent(a, "LEAD_REMINDER_1", "lead-r1", yesterday);
    await db().lead.update({ where: { id: a }, data: { waRepliedAt: new Date() } });
    await db().lead.update({ where: { id: b }, data: { waRepliedAt: yesterday } });
    // Messages to members don't count.
    await db().whatsAppMessage.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, kind: "WELCOME", dedupeKey: `welcome:${w.memberA.id}`, paramsEnc: "x", status: "SENT", sentAt: new Date(), notAfter: new Date(Date.now() + HOUR) } });
    const dashboard = await callApi<{ followUps: { autoWhatsApp?: unknown } }>(dashboardRoute.GET, { token: tokens.desk });
    expect(dashboard.body.followUps.autoWhatsApp).toEqual({ sentToday: 2, repliedToday: 1 });
    expect(staffDashboardResponseSchema.safeParse(dashboard.body).success).toBe(true);
  });
});
