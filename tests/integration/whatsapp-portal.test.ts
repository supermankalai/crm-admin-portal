import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { WA_KINDS } from "@/domain/whatsapp";
import { NotFoundError } from "@/server/errors";
import { memberMessages, whatsappTab } from "@/server/services/whatsapp/history";
import { messageCrypto, whatsappCrypto } from "@/server/services/whatsapp/shared";
import { templateList } from "@/server/services/whatsapp/templates";
import { usageView } from "@/server/services/whatsapp/usage";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** What the WhatsApp tab and the member page show (design: "Screens"). */

let w: World;
let owner: TenantContext;
let desk: TenantContext;
let ownerB: TenantContext;
const db = () => getOwnerDb();
const DAY = 86_400_000;
const u = (x: { id: string; name: string; email: string }) => ({ ...x, isSuperAdmin: false });

async function message(memberId: string, key: string, minutesAgo: number, sentBody: string | null) {
  const id = `msg${key}`;
  const c = messageCrypto(w.gymA.id, id);
  await db().whatsAppMessage.create({
    data: {
      id,
      gymId: w.gymA.id,
      memberId,
      kind: "WELCOME",
      dedupeKey: key,
      paramsEnc: c.encParams({ name: "Alice", gym: "Gym A" }),
      bodyEnc: sentBody ? c.encBody(sentBody) : null,
      status: sentBody ? "SENT" : "QUEUED",
      notAfter: new Date(Date.now() + DAY),
      createdAt: new Date(Date.now() - minutesAgo * 60_000),
    },
  });
}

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
  ownerB = (await resolveTenant(u(w.users.ownerB), "gym-b"))!;
});

beforeEach(async () => {
  await db().whatsAppMessage.deleteMany({});
  await db().whatsAppTemplate.deleteMany({});
  await db().whatsAppConnection.deleteMany({});
});

afterAll(disconnectAll);

describe("member page history", () => {
  it("shows the wording each message had, newest first, and the current wording for ones still waiting", async () => {
    await db().whatsAppTemplate.create({ data: { gymId: w.gymA.id, kind: "WELCOME", liveName: "gp_welcome_1", liveBody: "Hello {name}, this is {gym}.", liveVersion: 1 } });
    await message(w.memberA.id, "old", 60, "Hi Alice, welcome to Gym A!");
    await message(w.memberA.id, "new", 1, null);
    const list = await memberMessages(owner, w.memberA.id);
    expect(list.map((m) => [m.status, m.body])).toEqual([
      ["QUEUED", "Hello Alice, this is Gym A."],
      ["SENT", "Hi Alice, welcome to Gym A!"],
    ]);
    expect(list[0]).toMatchObject({ kind: "WELCOME", label: expect.any(String) });
  });

  it("still lists a message whose details can't be read", async () => {
    await db().whatsAppMessage.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, kind: "PAYMENT", dedupeKey: "bad", paramsEnc: "garbage", status: "FAILED", notAfter: new Date(Date.now() + DAY) } });
    expect(await memberMessages(owner, w.memberA.id)).toEqual([expect.objectContaining({ kind: "PAYMENT", status: "FAILED", body: "" })]);
  });

  it("says in plain words why a message failed", async () => {
    await db().whatsAppMessage.create({
      data: { gymId: w.gymA.id, memberId: w.memberA.id, kind: "PAYMENT", dedupeKey: "undeliverable", paramsEnc: "garbage", status: "FAILED", statusReason: "meta", errorCode: 131026, notAfter: new Date(Date.now() + DAY) },
    });
    expect(await memberMessages(owner, w.memberA.id)).toEqual([
      expect.objectContaining({ status: "FAILED", reason: "The number isn't on WhatsApp, or can't receive messages right now." }),
    ]);
  });

  it("never shows another gym's member", async () => {
    await expect(memberMessages(ownerB, w.memberA.id)).rejects.toThrow(NotFoundError);
  });
});

describe("the WhatsApp tab", () => {
  it("lets front desk look without secrets and without the controls", async () => {
    const id = "connA";
    await db().whatsAppConnection.create({
      data: { id, gymId: w.gymA.id, wabaId: "5550001", phoneNumberId: "5550002", displayPhone: "+91 98765 43210", verifiedName: "Gym A", connectedById: w.staff.ownerA.id, tokenEnc: whatsappCrypto(w.gymA.id, id).encToken("business-token") },
    });
    const tab = await whatsappTab(desk);
    expect(tab.canManage).toBe(false);
    expect(tab.templates).toHaveLength(WA_KINDS.length);
    expect(tab.status.connection).toMatchObject({ displayPhone: "+91 98765 43210" });
    expect(JSON.stringify(tab)).not.toMatch(/business-token|tokenEnc|pinEnc/);
    expect((await whatsappTab(owner)).canManage).toBe(true);
  });

  it("shows zero usage before anything was connected", async () => {
    const v = await usageView(owner, "last");
    expect(v.totalCostMinor).toBe(0);
    expect(v.syncedAt).toBeNull();
    expect(v.byKind.every((k) => k.sent === 0 && k.failed === 0)).toBe(true);
    expect(v.leadsReplied).toBe(0);
  });

  it("the page lists 12 messages in two groups, with counts", async () => {
    const lead = await db().lead.create({ data: { gymId: w.gymA.id, firstName: "Kiran", lastName: "P", phoneEnc: "x", phoneBlindIndex: "portal-lead-1", source: "WALK_IN", waRepliedAt: new Date() } });
    const row = (key: string, status: "SENT" | "QUEUED", sentAt: Date | null) =>
      db().whatsAppMessage.create({ data: { gymId: w.gymA.id, leadId: lead.id, kind: "LEAD_FIRST", dedupeKey: key, paramsEnc: "x", status, sentAt, notAfter: new Date(Date.now() + DAY) } });
    await row("now", "SENT", new Date());
    await row("old", "SENT", new Date(Date.now() - 40 * DAY));
    await row("waiting", "QUEUED", null);
    const list = await templateList(owner);
    expect(list).toHaveLength(12);
    expect(list.filter((t) => t.group === "LEADS")).toHaveLength(7);
    expect(list.filter((t) => t.group === "MEMBERS").map((t) => t.kind)).toEqual(["WELCOME", "EXPIRING", "EXPIRED", "PAYMENT", "APP_INVITE"]);
    expect(list.find((t) => t.kind === "LEAD_FIRST")).toMatchObject({ sentThisMonth: 1, waiting: 1 });
    expect(list.find((t) => t.kind === "WELCOME")).toMatchObject({ sentThisMonth: 0, waiting: 0 });
    expect((await usageView(owner, "this")).leadsReplied).toBe(1);
    await db().lead.delete({ where: { id: lead.id } });
  });
});
