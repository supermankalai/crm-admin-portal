import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { templateName, WA_DEFAULT_BODY, WA_KINDS, WA_LEAD_KINDS, type WaLeadKind } from "@/domain/whatsapp";
import { WhatsAppApiError } from "@/server/whatsapp/graph";
import { ForbiddenError, ValidationError } from "@/server/errors";
import { whatsappCrypto } from "@/server/services/whatsapp/shared";
import { applyTemplateStatus, pollPendingTemplates, saveTemplate, submitDefaultTemplates, submitMissingKinds, templateList } from "@/server/services/whatsapp/templates";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { FakeWhatsAppGraph } from "../support/fake-whatsapp";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** The four messages' wording: defaults, new versions, Meta's review (design: "Messages and wording"). */

let w: World;
let owner: TenantContext;
let desk: TenantContext;
let graph: FakeWhatsAppGraph;
let connId = "";
const db = () => getOwnerDb();
const DAY = 86_400_000;
const u = (x: { id: string; name: string; email: string }) => ({ ...x, isSuperAdmin: false });
const run = <T>(fn: (tx: Parameters<Parameters<ReturnType<typeof getOwnerDb>["$transaction"]>[0]>[0]) => Promise<T>) => db().$transaction(fn);
const conn = () => ({ gymId: w.gymA.id, wabaId: "5550001", token: "business-token" });
const row = (kind: "WELCOME" | "EXPIRING" | "EXPIRED" | "PAYMENT") => db().whatsAppTemplate.findUniqueOrThrow({ where: { gymId_kind: { gymId: w.gymA.id, kind } } });
const approveAll = async () => {
  for (const name of [...graph.templates.keys()]) graph.review(name, "APPROVED");
  await pollPendingTemplates(db(), graph, new Date(Date.now() + 11 * 60_000));
};

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  await db().platformPlan.updateMany({ data: { featureMarketing: true } });
  for (const g of [w.gymA, w.gymB]) {
    await db().gym.update({ where: { id: g.id }, data: { status: "ACTIVE" } });
    await db().gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - DAY), currentPeriodEnd: new Date(Date.now() + 30 * DAY) } });
  }
  owner = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
});

beforeEach(async () => {
  graph = new FakeWhatsAppGraph();
  await db().notification.deleteMany({});
  await db().whatsAppMessage.deleteMany({});
  await db().whatsAppTemplate.deleteMany({});
  await db().whatsAppConnection.deleteMany({});
  const c = await db().whatsAppConnection.create({
    data: { gymId: w.gymA.id, wabaId: "5550001", phoneNumberId: "5550002", displayPhone: "+91 98765 43210", verifiedName: "Gym A", connectedById: w.staff.ownerA.id },
  });
  connId = c.id;
  await db().whatsAppConnection.update({ where: { id: connId }, data: { tokenEnc: whatsappCrypto(w.gymA.id, connId).encToken("business-token") } });
  await submitDefaultTemplates(run, graph, conn());
});

afterAll(disconnectAll);

describe("default wording", () => {
  it("is sent to Meta for review at connect, all switched off", async () => {
    expect([...graph.templates.keys()].sort()).toEqual(WA_KINDS.map((k) => templateName(k, 1)).sort());
    expect(graph.templates.get("gp_welcome_1")!.body).toBe(WA_DEFAULT_BODY.WELCOME);
    const w1 = await row("WELCOME");
    expect(w1).toMatchObject({ enabled: false, liveName: null, pendingName: "gp_welcome_1", pendingStatus: "PENDING", pendingBody: WA_DEFAULT_BODY.WELCOME });
    const list = await templateList(owner);
    expect(list.find((t) => t.kind === "WELCOME")).toMatchObject({ available: false, pending: { status: "PENDING" } });
  });

  it("adopts GymPilot's approved wording already in the account (reconnect)", async () => {
    await db().whatsAppTemplate.deleteMany({});
    graph.templates.clear();
    await graph.createTemplate("5550001", "t", { name: "gp_welcome_2", body: "Hi {name}, so glad you joined {gym} today!", examples: {} });
    graph.review("gp_welcome_2", "APPROVED");
    await submitDefaultTemplates(run, graph, conn());
    expect(await row("WELCOME")).toMatchObject({ liveName: "gp_welcome_2", liveVersion: 2, liveBody: "Hi {name}, so glad you joined {gym} today!", pendingName: null });
    expect(graph.templates.has("gp_welcome_1")).toBe(false);
    expect(graph.templates.has("gp_payment_1")).toBe(true);
  });
});

describe("default wording Meta refused", () => {
  const refuse = () => new WhatsAppApiError("This template has too many variables for its length.", 400, 100, 2388293);

  it("are long enough for their fill-ins (Meta refuses about 2 words per fill-in or fewer)", () => {
    for (const kind of WA_KINDS) {
      const fillIns = WA_DEFAULT_BODY[kind].match(/\{[a-z_]+\}/g)!.length;
      const words = WA_DEFAULT_BODY[kind].replace(/\{[a-z_]+\}/g, "").split(/\s+/).filter((x) => /\w/.test(x)).length;
      expect(words, kind).toBeGreaterThan(fillIns * 3);
    }
  });

  it("one refusal at connect doesn't stop the other messages being sent to Meta", async () => {
    await db().whatsAppTemplate.deleteMany({});
    graph.templates.clear();
    graph.failNext = refuse();
    graph.failOn = "createTemplate";
    await submitDefaultTemplates(run, graph, conn());
    expect([...graph.templates.keys()].sort()).toHaveLength(WA_KINDS.length - 1);
  });

  it("the owner can send a never-submitted message to Meta without changing its wording", async () => {
    await db().whatsAppTemplate.update({ where: { gymId_kind: { gymId: w.gymA.id, kind: "PAYMENT" } }, data: { pendingName: null, pendingId: null, pendingBody: null, pendingStatus: null } });
    graph.templates.delete("gp_payment_1"); // Meta refused it, so it never existed there
    const before = graph.templates.size;
    const r = await saveTemplate(owner, graph, { kind: "PAYMENT", body: WA_DEFAULT_BODY.PAYMENT, enabled: false });
    expect(r.submitted).toBe(true);
    expect(graph.templates.size).toBe(before + 1);
    expect((await row("PAYMENT")).pendingStatus).toBe("PENDING");
  });

  it("shows a never-submitted message as not sent yet", async () => {
    await db().whatsAppTemplate.update({ where: { gymId_kind: { gymId: w.gymA.id, kind: "PAYMENT" } }, data: { pendingName: null, pendingId: null, pendingBody: null, pendingStatus: null } });
    const t = (await templateList(owner)).find((x) => x.kind === "PAYMENT")!;
    expect(t.notSubmitted).toBe(true);
  });
});

describe("Meta's review", () => {
  it("makes approved wording live", async () => {
    await approveAll();
    expect(await row("WELCOME")).toMatchObject({ liveName: "gp_welcome_1", liveVersion: 1, liveBody: WA_DEFAULT_BODY.WELCOME, pendingName: null, pendingStatus: null });
    expect((await templateList(owner)).find((t) => t.kind === "WELCOME")).toMatchObject({ available: true, pending: null });
  });

  it("keeps the live wording while a new version waits, then swaps and deletes the old one", async () => {
    await approveAll();
    const body = "Hi {name}, welcome to the {gym} family. Let's train!";
    expect(await saveTemplate(owner, graph, { kind: "WELCOME", body, enabled: true })).toMatchObject({ submitted: true });
    expect(await row("WELCOME")).toMatchObject({ enabled: true, liveName: "gp_welcome_1", pendingName: "gp_welcome_2", pendingBody: body, pendingStatus: "PENDING" });
    await expect(saveTemplate(owner, graph, { kind: "WELCOME", body: body + " Again.", enabled: true })).rejects.toThrow(ValidationError);
    await applyTemplateStatus(run, graph, conn(), { name: "gp_welcome_2", status: "APPROVED", category: "UTILITY", rejectedReason: null });
    expect(await row("WELCOME")).toMatchObject({ liveName: "gp_welcome_2", liveVersion: 2, liveBody: body, pendingName: null });
    expect(graph.templates.has("gp_welcome_1")).toBe(false);
  });

  it("records a rejection, tells the owner once, and keeps the live wording", async () => {
    await approveAll();
    await saveTemplate(owner, graph, { kind: "PAYMENT", body: "Hi {name}, your payment of {amount} was received at {gym}. Thanks a lot!", enabled: true });
    const update = { name: "gp_payment_2", status: "REJECTED", category: "UTILITY", rejectedReason: "INVALID_FORMAT" };
    await applyTemplateStatus(run, graph, conn(), update);
    await applyTemplateStatus(run, graph, conn(), update);
    expect(await row("PAYMENT")).toMatchObject({ liveName: "gp_payment_1", pendingName: "gp_payment_2", pendingStatus: "REJECTED", rejectReason: "INVALID_FORMAT" });
    const notes = await db().notification.findMany({ where: { gymId: w.gymA.id, type: "WHATSAPP_ATTENTION" } });
    expect(notes.map((n) => n.recipientUserId)).toEqual([w.users.ownerA.id]);
    // A new change after a rejection is allowed, with the next version number.
    await saveTemplate(owner, graph, { kind: "PAYMENT", body: "Hi {name}, we got your {amount} at {gym}. Thank you!", enabled: true });
    expect(await row("PAYMENT")).toMatchObject({ pendingName: "gp_payment_3", pendingStatus: "PENDING" });
  });

  it("blocks a live template Meta paused, until it is approved again", async () => {
    await approveAll();
    await applyTemplateStatus(run, graph, conn(), { name: "gp_welcome_1", status: "PAUSED", category: "UTILITY", rejectedReason: null });
    expect((await templateList(owner)).find((t) => t.kind === "WELCOME")!.available).toBe(false);
    await applyTemplateStatus(run, graph, conn(), { name: "gp_welcome_1", status: "APPROVED", category: "UTILITY", rejectedReason: null });
    expect((await templateList(owner)).find((t) => t.kind === "WELCOME")!.available).toBe(true);
  });

  it("polls pending versions at most every 10 minutes", async () => {
    for (const name of [...graph.templates.keys()]) graph.review(name, "APPROVED");
    const now = new Date();
    expect(await pollPendingTemplates(db(), graph, now)).toBe(WA_KINDS.length);
    await saveTemplate(owner, graph, { kind: "EXPIRED", body: "Hi {name}, your {plan} plan at {gym} ended on {end_date}. We hope to see you back soon!", enabled: true });
    graph.review("gp_expired_2", "APPROVED");
    expect(await pollPendingTemplates(db(), graph, new Date(now.getTime() + 5 * 60_000))).toBe(0);
    expect(await pollPendingTemplates(db(), graph, new Date(now.getTime() + 11 * 60_000))).toBe(1);
  });
});

describe("the owner's settings", () => {
  it("refuses wording that breaks the rules, and warns about offers", async () => {
    await approveAll();
    await expect(saveTemplate(owner, graph, { kind: "WELCOME", body: "Hi {name}, your {plan} starts today. Welcome!", enabled: true })).rejects.toThrow(ValidationError);
    const r = await saveTemplate(owner, graph, { kind: "EXPIRING", body: "Hi {name}, renew at {gym} before {end_date} and get 10% off. See you!", enabled: true });
    expect(r).toMatchObject({ submitted: true, offerWarning: true });
    expect((await templateList(owner)).find((t) => t.kind === "EXPIRING")!.offerWarning).toBe(true);
  });

  it("saves the switch and days-before without Meta when the wording is unchanged", async () => {
    await approveAll();
    const before = graph.calls.length;
    expect(await saveTemplate(owner, graph, { kind: "EXPIRING", body: WA_DEFAULT_BODY.EXPIRING, enabled: true, daysBefore: 5 })).toMatchObject({ submitted: false });
    expect(graph.calls.length).toBe(before);
    expect(await row("EXPIRING")).toMatchObject({ enabled: true, daysBefore: 5 });
  });

  it("cancels waiting messages when a message is switched off", async () => {
    await approveAll();
    const base = { gymId: w.gymA.id, memberId: w.memberA.id, paramsEnc: "enc", notAfter: new Date(Date.now() + DAY) };
    await db().whatsAppMessage.createMany({
      data: [
        { ...base, kind: "EXPIRING", dedupeKey: "expiring:a", status: "QUEUED" },
        { ...base, kind: "EXPIRING", dedupeKey: "expiring:b", status: "SENT" },
        { ...base, kind: "WELCOME", dedupeKey: "welcome:a", status: "QUEUED" },
      ],
    });
    await saveTemplate(owner, graph, { kind: "EXPIRING", body: WA_DEFAULT_BODY.EXPIRING, enabled: false });
    const rows = await db().whatsAppMessage.findMany({ orderBy: { dedupeKey: "asc" } });
    expect(rows.map((r) => [r.dedupeKey, r.status])).toEqual([
      ["expiring:a", "CANCELLED"],
      ["expiring:b", "SENT"],
      ["welcome:a", "QUEUED"],
    ]);
  });

  it("is for managers only", async () => {
    await expect(saveTemplate(desk, graph, { kind: "WELCOME", body: WA_DEFAULT_BODY.WELCOME, enabled: true })).rejects.toThrow(ForbiddenError);
    expect((await templateList(desk)).length).toBe(WA_KINDS.length);
  });
});

describe("lead messages (follow-ups part 2)", () => {
  const leadRow = (kind: WaLeadKind) => db().whatsAppTemplate.findUniqueOrThrow({ where: { gymId_kind: { gymId: w.gymA.id, kind } } });

  it("new kinds are submitted once, with their category", async () => {
    // A gym connected before lead messages existed: only the four member rows.
    for (const k of WA_LEAD_KINDS) graph.templates.delete(templateName(k, 1));
    await db().whatsAppTemplate.deleteMany({ where: { gymId: w.gymA.id, kind: { in: [...WA_LEAD_KINDS] } } });
    expect(await submitMissingKinds(run, graph, conn())).toBe(7);
    expect(graph.templates.get("gp_lead_first_1")!.category).toBe("MARKETING");
    expect(graph.templates.get("gp_trial_booked_1")!.category).toBe("UTILITY");
    expect(await submitMissingKinds(run, graph, conn())).toBe(0);
    expect(await db().whatsAppTemplate.count({ where: { gymId: w.gymA.id } })).toBe(WA_KINDS.length);
    expect(await leadRow("LEAD_REMINDER_2")).toMatchObject({ enabled: false, pendingName: "gp_lead_reminder_2_1", pendingStatus: "PENDING" });
  });

  it("Meta's approval of a reminder's wording makes it live", async () => {
    graph.review("gp_lead_reminder_1_1", "APPROVED", null, "MARKETING");
    await pollPendingTemplates(db(), graph, new Date(Date.now() + 11 * 60_000));
    expect(await leadRow("LEAD_REMINDER_1")).toMatchObject({ liveName: "gp_lead_reminder_1_1", liveCategory: "MARKETING", pendingName: null });
  });

  it("switching on records enabledAt, and saving again while on keeps it", async () => {
    expect((await leadRow("LEAD_FIRST")).enabledAt).toBeNull();
    await saveTemplate(owner, graph, { kind: "LEAD_FIRST", body: WA_DEFAULT_BODY.LEAD_FIRST, enabled: true });
    const first = (await leadRow("LEAD_FIRST")).enabledAt;
    expect(first).toBeInstanceOf(Date);
    await saveTemplate(owner, graph, { kind: "LEAD_FIRST", body: WA_DEFAULT_BODY.LEAD_FIRST, enabled: true });
    expect((await leadRow("LEAD_FIRST")).enabledAt).toEqual(first);
  });
});
