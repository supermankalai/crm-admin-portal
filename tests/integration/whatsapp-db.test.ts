import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Tx } from "@/server/db/context";
import { createTwoGyms, type World } from "../support/fixtures";
import { asApp, disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/**
 * WhatsApp tables (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md): webhook events are
 * stored only through app_wa_webhook_store(), each gym's rows are its own, and an outbox key never
 * repeats within a gym.
 */

let w: World;
let connA = "";
const db = () => getOwnerDb();
const anon = <T>(fn: (tx: Tx) => Promise<T>) => asApp({}, fn);
const DAY = 86_400_000;

const store = (phone: string | null, waba: string | null) =>
  anon((tx) => tx.$queryRaw<{ id: string | null }[]>`SELECT app_wa_webhook_store(${phone}, ${waba}, 'messages', '{"x":1}'::jsonb) AS id`).then((r) => r[0].id);

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db().gym.update({ where: { id: g.id }, data: { status: "ACTIVE" } });
    await db().gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - DAY), currentPeriodEnd: new Date(Date.now() + 30 * DAY) } });
  }
});

beforeEach(async () => {
  await db().whatsAppWebhookEvent.deleteMany({});
  await db().whatsAppMessage.deleteMany({});
  await db().whatsAppTemplate.deleteMany({});
  await db().whatsAppConnection.deleteMany({});
  connA = (
    await db().whatsAppConnection.create({
      data: { gymId: w.gymA.id, status: "CONNECTED", wabaId: "w-a", phoneNumberId: "pn-a", displayPhone: "+91 98765 43210", verifiedName: "Gym A", coexistence: false, tokenEnc: "enc", connectedById: w.staff.ownerA.id },
    })
  ).id;
});

afterAll(disconnectAll);

describe("webhook events", () => {
  it("are stored for the gym that owns the phone number, or the WhatsApp account when there's no number", async () => {
    expect(await store("pn-a", null)).toBeTruthy();
    expect(await store(null, "w-a")).toBeTruthy();
    expect(await db().whatsAppWebhookEvent.findMany()).toMatchObject([
      { gymId: w.gymA.id, field: "messages", status: "PENDING" },
      { gymId: w.gymA.id, field: "messages", status: "PENDING" },
    ]);
  });

  it("are ignored for numbers no gym has connected, or a disconnected one", async () => {
    expect(await store("pn-x", "w-x")).toBeNull();
    // Another number in the gym's WhatsApp account that GymPilot doesn't send from.
    expect(await store("pn-x", "w-a")).toBeNull();
    await db().whatsAppConnection.update({ where: { id: connA }, data: { status: "DISCONNECTED" } });
    expect(await store("pn-a", "w-a")).toBeNull();
    expect(await db().whatsAppWebhookEvent.count()).toBe(0);
  });

  it("can't be written directly by the app role", async () => {
    await expect(
      asApp({ userId: w.users.ownerA.id, gymId: w.gymA.id }, (tx) => tx.whatsAppWebhookEvent.create({ data: { gymId: w.gymA.id, field: "messages", payload: {} } }))
    ).rejects.toThrow();
  });
});

describe("constraints", () => {
  it("connects a phone number to one gym only", async () => {
    await expect(
      db().whatsAppConnection.create({
        data: { gymId: w.gymB.id, status: "CONNECTED", wabaId: "w-b", phoneNumberId: "pn-a", displayPhone: "x", verifiedName: "Gym B", coexistence: false, connectedById: w.staff.ownerB.id },
      })
    ).rejects.toThrow();
  });

  it("never repeats an outbox key within a gym", async () => {
    const row = { gymId: w.gymA.id, memberId: w.memberA.id, kind: "WELCOME" as const, dedupeKey: `welcome:${w.memberA.id}`, paramsEnc: "enc", notAfter: new Date(Date.now() + DAY) };
    await db().whatsAppMessage.create({ data: row });
    await expect(db().whatsAppMessage.create({ data: row })).rejects.toThrow();
    expect(await db().whatsAppMessage.count()).toBe(1);
  });

  it("keeps a member's consent fields", async () => {
    const m = await db().member.update({ where: { id: w.memberA.id }, data: { whatsappOptIn: true, whatsappOptInAt: new Date(), whatsappOptInSource: "STAFF" }, select: { whatsappOptIn: true, whatsappOptOutAt: true } });
    expect(m).toEqual({ whatsappOptIn: true, whatsappOptOutAt: null });
  });
});

describe("row-level security", () => {
  beforeEach(async () => {
    await db().whatsAppTemplate.create({ data: { gymId: w.gymA.id, kind: "WELCOME" } });
    await db().whatsAppMessage.create({
      data: { gymId: w.gymA.id, memberId: w.memberA.id, kind: "WELCOME", dedupeKey: "welcome:x", paramsEnc: "enc", notAfter: new Date(Date.now() + DAY) },
    });
  });

  it("keeps each gym's WhatsApp rows to itself", async () => {
    const b = { userId: w.users.ownerB.id, gymId: w.gymB.id };
    expect(await asApp(b, (tx) => tx.whatsAppConnection.count())).toBe(0);
    expect(await asApp(b, (tx) => tx.whatsAppTemplate.count())).toBe(0);
    expect(await asApp(b, (tx) => tx.whatsAppMessage.count())).toBe(0);
    expect(await asApp({ userId: w.users.deskA.id, gymId: w.gymA.id }, (tx) => tx.whatsAppConnection.count())).toBe(1);
  });

  it("shows nothing without a gym session", async () => {
    expect(await anon((tx) => tx.whatsAppConnection.count())).toBe(0);
    expect(await anon((tx) => tx.whatsAppMessage.count())).toBe(0);
    expect(await anon((tx) => tx.whatsAppWebhookEvent.count())).toBe(0);
  });

  it("removes a member's messages with the member", async () => {
    await db().whatsAppMessage.deleteMany({});
    const m = await db().member.create({ data: { gymId: w.gymA.id, memberNumber: 990, firstName: "Del", lastName: "Me", checkInCode: "DEL990" } });
    await db().whatsAppMessage.create({ data: { gymId: w.gymA.id, memberId: m.id, kind: "WELCOME", dedupeKey: `welcome:${m.id}`, paramsEnc: "enc", notAfter: new Date(Date.now() + DAY) } });
    await db().member.delete({ where: { id: m.id } });
    expect(await db().whatsAppMessage.count()).toBe(0);
  });
});
