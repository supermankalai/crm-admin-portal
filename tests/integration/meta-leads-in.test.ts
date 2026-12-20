import { createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Tx } from "@/server/db/context";
import { phoneBlindIndex } from "@/server/crypto";
import { UnauthenticatedError } from "@/server/errors";
import { metaTokens } from "@/server/services/marketing/meta/tokens";
import { processMetaEvent } from "@/server/services/marketing/meta/process";
import { storeWebhook, verifyWebhookChallenge } from "@/server/services/marketing/meta/webhook";
import { FakeMetaGraph, metaLead } from "../support/fake-meta";
import { createTwoGyms, type World } from "../support/fixtures";
import { asApp, disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Leads arriving from Meta (docs/MARKETING_META.md D3): signed webhook → stored event → lead. */

let w: World;
let graph: FakeMetaGraph;
const db = () => getOwnerDb();
const run = <T>(fn: (tx: Tx) => Promise<T>) => asApp({}, fn);
const DAY = 86_400_000;
const SECRET = "test-meta-app-secret-000000000001";

const body = (...leadgens: string[]) =>
  JSON.stringify({
    object: "page",
    entry: [{ id: "111", time: 1, changes: leadgens.map((id) => ({ field: "leadgen", value: { leadgen_id: id, page_id: "111", form_id: "900", ad_id: "501", created_time: Math.floor(Date.now() / 1000) } })) }],
  });
const sign = (raw: string) => `sha256=${createHmac("sha256", SECRET).update(raw).digest("hex")}`;

async function receive(...leadgens: string[]) {
  const raw = body(...leadgens);
  const ids = await storeWebhook(raw, sign(raw));
  return Promise.all(ids.map((id) => processMetaEvent(run, graph, id)));
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: "Asia/Kolkata" } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - DAY), currentPeriodEnd: new Date(Date.now() + 30 * DAY) } });
});

beforeEach(async () => {
  graph = new FakeMetaGraph();
  await db().metaConversionEvent.deleteMany({});
  await db().metaWebhookEvent.deleteMany({});
  await db().leadActivity.deleteMany({});
  await db().lead.deleteMany({});
  await db().metaConnection.deleteMany({});
  const conn = await db().metaConnection.create({ data: { gymId: w.gymA.id, status: "CONNECTED", pageId: "111", pageName: "Gym A", connectedById: w.staff.ownerA.id } });
  const t = metaTokens(w.gymA.id, conn.id);
  await db().metaConnection.update({ where: { id: conn.id }, data: { pageTokenEnc: t.encPage("page-token-a"), userTokenEnc: t.encUser("user-token-a") } });
});

afterAll(disconnectAll);

const leads = () => db().lead.findMany({ where: { gymId: w.gymA.id } });

describe("a signed lead webhook", () => {
  it("becomes a Facebook lead with the form's answers", async () => {
    graph.leads.set("1001", metaLead("1001", { field_data: [
      { name: "full_name", values: ["Priya Raman"] },
      { name: "phone_number", values: ["+91 98765 43210"] },
      { name: "what_is_your_goal?", values: ["Lose weight"] },
      { name: "injuries", values: ["knee"] },
    ] }));
    expect(await receive("1001")).toEqual(["created"]);
    const [lead] = await leads();
    expect(lead).toMatchObject({ firstName: "Priya", lastName: "Raman", source: "FACEBOOK", goal: "WEIGHT_LOSS", metaLeadId: "1001", metaCampaignName: "New year offer", createdVia: "META" });
    expect(lead.phoneBlindIndex).toBe(phoneBlindIndex(w.gymA.id, "+919876543210"));
    expect(lead.phoneEnc).not.toContain("98765");
    expect(lead.noteEnc).not.toBeNull();
    expect(graph.calls).toEqual(["getLead"]);
  });

  it("marks Instagram leads", async () => {
    graph.leads.set("1001", metaLead("1001", { platform: "ig" }));
    await receive("1001");
    expect((await leads())[0].source).toBe("INSTAGRAM");
  });

  it("makes one lead when Meta sends the same lead twice", async () => {
    graph.leads.set("1001", metaLead("1001"));
    await receive("1001");
    expect(await receive("1001")).toEqual([]);
    expect(await leads()).toHaveLength(1);
  });

  it("flags test leads and never queues them for Meta", async () => {
    graph.leads.set("1001", metaLead("1001", { name: "<test lead: dummy data for full_name>" }));
    await receive("1001");
    expect((await leads())[0].metaTest).toBe(true);
    expect(await db().metaConversionEvent.count()).toBe(0);
  });

  it("skips a lead without a phone number", async () => {
    graph.leads.set("1001", metaLead("1001", { field_data: [{ name: "full_name", values: ["No Phone"] }] }));
    expect(await receive("1001")).toEqual(["skipped"]);
    expect(await leads()).toHaveLength(0);
    expect(await db().metaWebhookEvent.findFirst()).toMatchObject({ status: "SKIPPED", lastError: "no phone" });
  });

  it("keeps a number that isn't a mobile, with a note to check it", async () => {
    graph.leads.set("1001", metaLead("1001", { phone: "12345" }));
    expect(await receive("1001")).toEqual(["created"]);
    const [lead] = await leads();
    expect(await db().leadActivity.findMany({ where: { leadId: lead.id }, orderBy: { at: "asc" } })).toMatchObject([{ kind: "META_RECEIVED" }, { kind: "NOTE", body: expect.stringContaining("Check this number") }]);
  });
});

describe("Meta errors", () => {
  it("asks the gym to reconnect when the token is refused", async () => {
    graph.failWith = FakeMetaGraph.error(190);
    expect(await receive("1001")).toEqual(["failed"]);
    expect(await db().metaWebhookEvent.findFirst()).toMatchObject({ status: "FAILED", nextTryAt: expect.any(Date) });
    expect(await db().metaConnection.findFirst()).toMatchObject({ status: "NEEDS_RECONNECT" });
  });

  it("retries a minute later when Meta is busy", async () => {
    graph.failWith = FakeMetaGraph.error(4);
    await receive("1001");
    const ev = await db().metaWebhookEvent.findFirstOrThrow();
    expect(ev.status).toBe("FAILED");
    expect(ev.nextTryAt!.getTime() - Date.now()).toBeGreaterThan(30_000);
    expect(ev.nextTryAt!.getTime() - Date.now()).toBeLessThan(90_000);
    expect((await db().metaConnection.findFirstOrThrow()).status).toBe("CONNECTED");
  });
});

describe("the webhook endpoint's checks", () => {
  it("refuses unsigned, wrongly signed or altered bodies", async () => {
    const raw = body("1001");
    await expect(storeWebhook(raw, null)).rejects.toBeInstanceOf(UnauthenticatedError);
    await expect(storeWebhook(raw, "sha256=" + "0".repeat(64))).rejects.toBeInstanceOf(UnauthenticatedError);
    await expect(storeWebhook(raw.replace("1001", "1002"), sign(raw))).rejects.toBeInstanceOf(UnauthenticatedError);
    expect(await db().metaWebhookEvent.count()).toBe(0);
  });

  it("ignores Pages no gym has connected and other webhook fields", async () => {
    const raw = JSON.stringify({ object: "page", entry: [{ id: "999", changes: [{ field: "leadgen", value: { leadgen_id: "1001", page_id: "999" } }, { field: "feed", value: {} }] }] });
    expect(await storeWebhook(raw, sign(raw))).toEqual([]);
    expect(await db().metaWebhookEvent.count()).toBe(0);
  });

  it("answers Meta's verification only with the right token", () => {
    expect(verifyWebhookChallenge({ mode: "subscribe", token: "test-meta-verify-token-0001", challenge: "abc" })).toBe("abc");
    expect(verifyWebhookChallenge({ mode: "subscribe", token: "wrong-token-000000000000", challenge: "abc" })).toBeNull();
    expect(verifyWebhookChallenge({ mode: "other", token: "test-meta-verify-token-0001", challenge: "abc" })).toBeNull();
  });
});
