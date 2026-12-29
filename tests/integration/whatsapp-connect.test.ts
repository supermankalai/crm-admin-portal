import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { templateName, WA_KINDS } from "@/domain/whatsapp";
import { AppError, ForbiddenError, ValidationError } from "@/server/errors";
import { connectWhatsApp, disconnectWhatsApp, whatsappStatus } from "@/server/services/whatsapp/connect";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { FakeWhatsAppGraph } from "../support/fake-whatsapp";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Connecting a gym's WhatsApp Business number (design: "Connecting"). */

let w: World;
let owner: TenantContext;
let ownerB: TenantContext;
let desk: TenantContext;
let graph: FakeWhatsAppGraph;
const db = () => getOwnerDb();
const DAY = 86_400_000;
const u = (x: { id: string; name: string; email: string }) => ({ ...x, isSuperAdmin: false });
const input = (over: Partial<{ wabaId: string; phoneNumberId: string; coexistence: boolean }> = {}) => ({
  code: "auth-code-1234567",
  wabaId: "5550001",
  phoneNumberId: "5550002",
  businessId: "5550003",
  coexistence: false,
  ...over,
});
const connA = () => db().whatsAppConnection.findUnique({ where: { gymId: w.gymA.id } });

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
  ownerB = (await resolveTenant(u(w.users.ownerB), "gym-b"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
});

beforeEach(async () => {
  graph = new FakeWhatsAppGraph();
  await db().whatsAppMessage.deleteMany({});
  await db().whatsAppTemplate.deleteMany({});
  await db().whatsAppConnection.deleteMany({});
});

afterAll(disconnectAll);

describe("connect", () => {
  it("stores the number, registers it, subscribes the app and submits the default wording", async () => {
    const r = await connectWhatsApp(owner, graph, input());
    expect(r).toEqual({ displayPhone: "+91 98765 43210", verifiedName: "Test Gym" });
    const c = (await connA())!;
    expect(c).toMatchObject({ status: "CONNECTED", wabaId: "5550001", phoneNumberId: "5550002", businessId: "5550003", currency: "INR", coexistence: false });
    expect(c.tokenEnc).toBeTruthy();
    expect(c.tokenEnc).not.toContain("business-token");
    expect(graph.subscribed.has("5550001")).toBe(true);
    expect(graph.registered.get("5550002")).toMatch(/^\d{6}$/);
    expect(await db().whatsAppTemplate.count({ where: { gymId: w.gymA.id } })).toBe(WA_KINDS.length);
    expect([...graph.templates.values()].filter((t) => t.status === "PENDING").map((t) => t.name).sort()).toEqual(WA_KINDS.map((k) => templateName(k, 1)).sort());
    const audit = await db().auditLog.findFirstOrThrow({ where: { action: "whatsapp.connected" } });
    expect(JSON.stringify(audit)).not.toContain("business-token");
    expect(JSON.stringify(audit)).toContain("Test Gym");
  });

  it("connects from the code alone when the popup's account details never arrive", async () => {
    await connectWhatsApp(owner, graph, { code: "auth-code-1234567", wabaId: null, phoneNumberId: null, businessId: null, coexistence: false });
    expect(await connA()).toMatchObject({ status: "CONNECTED", wabaId: "5550001", phoneNumberId: "5550002" });
  });

  it("says what to do when Meta shared no number, or several", async () => {
    graph.shared = [];
    await expect(connectWhatsApp(owner, graph, { code: "auth-code-1234567", wabaId: null, phoneNumberId: null, businessId: null, coexistence: false })).rejects.toThrow("add the gym's phone number");
    graph.shared = [{ wabaId: "5550001", phoneNumberId: "5550002" }, { wabaId: "5550001", phoneNumberId: "5550004" }];
    await expect(connectWhatsApp(owner, graph, { code: "auth-code-1234567", wabaId: null, phoneNumberId: null, businessId: null, coexistence: false })).rejects.toThrow("more than one number");
    expect(await connA()).toBeNull();
  });

  it("doesn't register a number connected from the WhatsApp Business app", async () => {
    await connectWhatsApp(owner, graph, input({ coexistence: true }));
    expect(graph.calls).not.toContain("register");
    expect((await connA())!.coexistence).toBe(true);
  });

  it("refuses a number the business didn't share, and stores nothing", async () => {
    graph.visible = false;
    await expect(connectWhatsApp(owner, graph, input())).rejects.toThrow(ValidationError);
    expect(await connA()).toBeNull();
    expect(graph.calls).not.toContain("subscribeApp");
  });

  it("refuses a number already connected to another gym, before touching Meta", async () => {
    await connectWhatsApp(owner, graph, input());
    const g2 = new FakeWhatsAppGraph();
    await expect(connectWhatsApp(ownerB, g2, input())).rejects.toThrow("already connected to another gym");
    expect(g2.calls).not.toContain("register");
    expect(await db().whatsAppConnection.count({ where: { gymId: w.gymB.id } })).toBe(0);
  });

  it("refuses a WhatsApp account another gym has connected, before touching Meta", async () => {
    await connectWhatsApp(owner, graph, input());
    const g2 = new FakeWhatsAppGraph();
    await expect(connectWhatsApp(ownerB, g2, input({ phoneNumberId: "5550099" }))).rejects.toThrow("WhatsApp account is already connected to another gym");
    expect(g2.calls).toEqual([]);
  });

  it("reconnects a number it disconnected, with the same PIN", async () => {
    await connectWhatsApp(owner, graph, input());
    const pin = graph.registered.get("5550002");
    await disconnectWhatsApp(owner, graph);
    await connectWhatsApp(owner, graph, input());
    expect((await connA())!.status).toBe("CONNECTED");
    expect(graph.registered.get("5550002")).toBe(pin);
  });

  it("lets a number move on once the other gym has disconnected it", async () => {
    await connectWhatsApp(owner, graph, input());
    await disconnectWhatsApp(owner, graph);
    await connectWhatsApp(ownerB, new FakeWhatsAppGraph(), input());
    expect(await db().whatsAppConnection.findUnique({ where: { gymId: w.gymB.id } })).toMatchObject({ status: "CONNECTED", phoneNumberId: "5550002" });
  });

  it("stores nothing when Meta can't register the number", async () => {
    graph.failNext = FakeWhatsAppGraph.error(133005);
    graph.failOn = "register";
    const e = await connectWhatsApp(owner, graph, input()).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe("wa_register");
    expect(await connA()).toBeNull();
    expect(await db().whatsAppTemplate.count()).toBe(0);
  });

  it("reconnects onto the same row and keeps the wording and switches", async () => {
    await connectWhatsApp(owner, graph, input());
    const first = (await connA())!;
    await db().whatsAppTemplate.update({ where: { gymId_kind: { gymId: w.gymA.id, kind: "WELCOME" } }, data: { enabled: true } });
    await db().whatsAppConnection.update({ where: { id: first.id }, data: { status: "NEEDS_RECONNECT" } });
    const created = graph.calls.filter((c) => c === "createTemplate").length;
    await connectWhatsApp(owner, graph, input());
    const again = (await connA())!;
    expect(again.id).toBe(first.id);
    expect(again.status).toBe("CONNECTED");
    expect(graph.calls.filter((c) => c === "createTemplate").length).toBe(created);
    expect((await db().whatsAppTemplate.findUniqueOrThrow({ where: { gymId_kind: { gymId: w.gymA.id, kind: "WELCOME" } } })).enabled).toBe(true);
  });
});

describe("disconnect", () => {
  it("cancels waiting messages and forgets the token, even if Meta's unsubscribe fails", async () => {
    await connectWhatsApp(owner, graph, input());
    await db().whatsAppMessage.create({
      data: { gymId: w.gymA.id, memberId: w.memberA.id, kind: "WELCOME", dedupeKey: "welcome:x", paramsEnc: "x", notAfter: new Date(Date.now() + DAY) },
    });
    graph.alwaysFail = FakeWhatsAppGraph.error(1, 500);
    graph.alwaysFailOn = "unsubscribeApp";
    await disconnectWhatsApp(owner, graph);
    const c = (await connA())!;
    expect(c).toMatchObject({ status: "DISCONNECTED", tokenEnc: null });
    expect(c.pinEnc).toBeTruthy();
    expect(await db().whatsAppMessage.findFirstOrThrow()).toMatchObject({ status: "CANCELLED", statusReason: "disconnected" });
  });

  it("stops the automatic messages running for enquiries", async () => {
    await connectWhatsApp(owner, graph, input());
    const lead = await db().lead.create({ data: { gymId: w.gymA.id, firstName: "Kavya", phoneEnc: "x", phoneBlindIndex: "bi-disc", source: "WALK_IN", autoStatus: "RUNNING", autoStartedAt: new Date() } });
    await disconnectWhatsApp(owner, graph);
    expect(await db().lead.findUniqueOrThrow({ where: { id: lead.id } })).toMatchObject({ autoStatus: "STOPPED", autoEndReason: "DISCONNECTED", autoEndedAt: expect.any(Date) });
    await db().lead.delete({ where: { id: lead.id } });
  });
});

describe("access", () => {
  it("is for owners and managers on a plan with marketing", async () => {
    await expect(connectWhatsApp(desk, graph, input())).rejects.toThrow(ForbiddenError);
    await expect(disconnectWhatsApp(desk, graph)).rejects.toThrow(ForbiddenError);
    await db().platformPlan.updateMany({ data: { featureMarketing: false } });
    try {
      const noMarketing = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
      await expect(connectWhatsApp(noMarketing, graph, input())).rejects.toThrow();
    } finally {
      await db().platformPlan.updateMany({ data: { featureMarketing: true } });
    }
    expect(await connA()).toBeNull();
  });

  it("shows the connection to front desk without any secret", async () => {
    await connectWhatsApp(owner, graph, input());
    const s = await whatsappStatus(desk);
    expect(s.configured).toBe(true);
    expect(s.connection).toMatchObject({ status: "CONNECTED", displayPhone: "+91 98765 43210", verifiedName: "Test Gym" });
    expect(s.managePaymentUrl).toContain("5550001");
    const keys = [...JSON.stringify(s).matchAll(/"([^"]+)":/g)].map((m) => m[1].toLowerCase());
    expect(keys.filter((k) => k.includes("token") || k.includes("pin"))).toEqual([]);
    expect(s.setup).toMatchObject({ paymentNeeded: false, anyEnabled: false });
  });
});
