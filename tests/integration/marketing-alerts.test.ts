import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, fromDateString, localDate, localDateTime } from "@/domain/dates";
import { preferenceFor } from "@/domain/notifications";
import { leadInputSchema } from "@/lib/validation/marketing";
import { generateGymNotifications } from "@/server/notifications";
import { createLead, setFollowUp } from "@/server/services/marketing/leads";
import { bookTrial } from "@/server/services/marketing/trial";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Lead alerts from the jobs run: new leads, follow-ups due, missed and finished trials. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
let w: World;
let owner: TenantContext;
let desk: TenantContext;
let managerUserId = "";
const db = () => getOwnerDb();
const u = (x: { id: string; name: string; email: string }) => ({ ...x, isSuperAdmin: false });
const run = () => generateGymNotifications(db() as never, w.gymA.id);
const alerts = (type: string, entityId: string) => db().notification.findMany({ where: { type: type as never, entityId } });
const lead = (ctx: TenantContext, phone: string, over: Record<string, unknown> = {}) =>
  createLead(ctx, leadInputSchema.parse({ firstName: "Lia", lastName: "L", phone, source: "INSTAGRAM", ...over }), meta);

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100 } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  await db().gymCounter.create({ data: { gymId: w.gymA.id, key: "member", value: 1 } });
  const mu = await db().user.create({ data: { email: "mona@alerts.test", name: "Mona", passwordHash: "$argon2id$x" } });
  await db().staffMember.create({ data: { gymId: w.gymA.id, userId: mu.id, role: "MANAGER" } });
  managerUserId = mu.id;
  owner = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
});

afterAll(disconnectAll);

describe("new leads", () => {
  it("an unassigned lead alerts owners and managers, not front desk; only once", async () => {
    // As the join form leaves it: nobody assigned, nobody told yet.
    const { leadId } = await lead(owner, "97000 00001");
    await db().lead.update({ where: { id: leadId }, data: { assignedToStaffId: null, newNotifiedAt: null, createdVia: "JOIN_FORM" } });
    expect((await db().lead.findUniqueOrThrow({ where: { id: leadId } })).newNotifiedAt).toBeNull();
    await run();
    await run();
    const sent = await alerts("LEAD_NEW", leadId);
    expect(sent.map((n) => n.recipientUserId).sort()).toEqual([w.users.ownerA.id, managerUserId].sort());
    expect(sent[0]).toMatchObject({ entityType: "Lead", title: "New lead" });
    expect((await db().lead.findUniqueOrThrow({ where: { id: leadId } })).newNotifiedAt).not.toBeNull();
  });

  it("a lead handed to front desk alerts only them; a lead you add yourself alerts nobody", async () => {
    const { leadId } = await lead(owner, "97000 00002", { assignedToStaffId: w.staff.deskA.id });
    const own = await lead(desk, "97000 00003");
    await run();
    expect((await alerts("LEAD_NEW", leadId)).map((n) => n.recipientUserId)).toEqual([w.users.deskA.id]);
    expect(await alerts("LEAD_NEW", own.leadId)).toHaveLength(0);
  });
});

describe("follow-ups", () => {
  it("a due follow-up alerts the assignee once", async () => {
    const { leadId } = await lead(desk, "97000 00004");
    await setFollowUp(desk, { leadId, dueAt: "2030-01-01T10:00", note: "Call back" }, meta);
    await db().lead.update({ where: { id: leadId }, data: { nextFollowUpAt: new Date(Date.now() - 60_000) } });
    await run();
    await run();
    const sent = await alerts("LEAD_FOLLOW_UP_DUE", leadId);
    expect(sent.map((n) => n.recipientUserId)).toEqual([w.users.deskA.id]);
    expect(sent[0].body).toContain("Call back");
  });

  it("a missed trial sets a follow-up and notes it once", async () => {
    const { leadId } = await lead(desk, "97000 00005");
    const { membershipId } = await bookTrial(desk, { leadId, startDate: today(), managerOverride: false }, meta);
    // The trial ended yesterday and they never came.
    await db().membership.update({ where: { id: membershipId }, data: { startDate: fromDateString(addDays(today(), -4)), endDate: fromDateString(addDays(today(), -1)) } });
    await run();
    await run();
    const l = await db().lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(l.nextFollowUpNote).toBe("Missed trial — call them");
    expect(l.nextFollowUpAt!.getTime()).toBeLessThanOrEqual(Date.now());
    expect(await db().leadActivity.count({ where: { leadId, kind: "TRIAL_ENDED" } })).toBe(1);
  });

  it("a visited trial that ended asks staff to talk about joining", async () => {
    const { leadId } = await lead(desk, "97000 00006");
    const { membershipId } = await bookTrial(desk, { leadId, startDate: today(), managerOverride: false }, meta);
    await db().membership.update({ where: { id: membershipId }, data: { startDate: fromDateString(addDays(today(), -4)), endDate: fromDateString(addDays(today(), -1)) } });
    await db().lead.update({ where: { id: leadId }, data: { stage: "TRIAL_VISITED", trialVisitedAt: new Date(Date.now() - 3 * 86_400_000) } });
    await run();
    await run();
    expect((await db().lead.findUniqueOrThrow({ where: { id: leadId } })).nextFollowUpNote).toBe("Trial ended — ask about joining");
    expect(await db().leadActivity.count({ where: { leadId, kind: "TRIAL_ENDED" } })).toBe(1);
  });

  it("a trial visitor not joined after 2 days gets a call task, once", async () => {
    const { leadId } = await lead(desk, "97000 00007");
    const { membershipId } = await bookTrial(desk, { leadId, startDate: today(), managerOverride: false }, meta);
    // A 7-day trial, half way through; they came in yesterday evening (as a check-in leaves it: no follow-up).
    await db().membership.update({ where: { id: membershipId }, data: { startDate: fromDateString(addDays(today(), -3)), endDate: fromDateString(addDays(today(), 3)) } });
    const visit = (daysAgo: number) =>
      db().lead.update({ where: { id: leadId }, data: { stage: "TRIAL_VISITED", trialVisitedAt: localDateTime(addDays(today(), -daysAgo), "18:00", TZ), nextFollowUpAt: null, nextFollowUpNote: null } });
    const at = (hhmm: string) => generateGymNotifications(db() as never, w.gymA.id, localDateTime(today(), hhmm, TZ));
    const tasks = () => db().leadActivity.findMany({ where: { leadId, kind: "FOLLOW_UP_SET", automatic: true } });
    await visit(1);
    await at("10:30");
    expect(await tasks()).toHaveLength(0); // only 1 day since the visit
    await visit(2);
    await at("09:30");
    expect(await tasks()).toHaveLength(0); // not before 10:00
    await at("10:30");
    await at("11:00");
    const l = await db().lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(l.nextFollowUpNote).toBe("Came for the trial, not joined yet");
    expect(l.nextFollowUpAt).toEqual(localDateTime(today(), "10:30", TZ));
    const set = await tasks();
    expect(set).toHaveLength(1);
    expect(set[0].data).toEqual({ task: "came_for_trial", membershipId });
    // Staff clearing it doesn't bring it back.
    await db().lead.update({ where: { id: leadId }, data: { nextFollowUpAt: null, nextFollowUpNote: null } });
    await at("12:00");
    expect((await db().lead.findUniqueOrThrow({ where: { id: leadId } })).nextFollowUpAt).toBeNull();
    expect(await tasks()).toHaveLength(1);
  });
});

describe("push", () => {
  it("lead alerts follow the Leads switch", () => {
    expect(preferenceFor("LEAD_NEW", "staff")).toBe("leads");
    expect(preferenceFor("LEAD_FOLLOW_UP_DUE", "staff")).toBe("leads");
  });
});
