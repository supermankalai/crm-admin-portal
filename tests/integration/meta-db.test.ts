import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Tx } from "@/server/db/context";
import { createTwoGyms, type World } from "../support/fixtures";
import { asApp, disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/**
 * Meta connect tables and functions (docs/MARKETING_META.md D3, D5, D14): webhook events are stored
 * and claimed through narrow functions, leads are created once per Meta lead, and stage changes fill
 * the outbox from every context (staff, fingerprint device).
 */

let w: World;
let connA = "";
let deviceA = "";
const db = () => getOwnerDb();
const anon = <T>(fn: (tx: Tx) => Promise<T>) => asApp({}, fn);
const DAY = 86_400_000;

const store = (leadgen: string, page = "p-a") =>
  anon((tx) => tx.$queryRaw<{ id: string | null }[]>`SELECT app_meta_webhook_store(${page}, ${leadgen}, '900', '501', now()) AS id`).then((r) => r[0].id);
const claim = (eventId: string) => anon((tx) => tx.$queryRaw<{ gym_id: string; page_token_enc: string; leadgen_id: string; via_import: boolean }[]>`SELECT * FROM app_meta_event_claim(${eventId})`);

function create(eventId: string, over: Partial<{ phoneBi: string; created: Date; test: boolean; platform: string; whatsapp: boolean }> = {}) {
  const o = { phoneBi: "bi-1", created: new Date(), test: false, platform: "fb", whatsapp: false, ...over };
  return anon((tx) =>
    tx.$queryRaw<{ r: string }[]>`
      SELECT app_meta_lead_create(${eventId}, ${createId()}, 'Priya', 'Raman', 'v1.x.y.z', ${o.phoneBi}, NULL, 'WEIGHT_LOSS', NULL, false, NULL,
                                  ${o.platform}, '900', '501', '401', '301', 'New year offer', ${o.test}, ${o.created}, false, ${o.whatsapp}) AS r`
  ).then((r) => r[0].r);
}

async function newLead(leadgen: string, over: Parameters<typeof create>[1] = {}) {
  const id = (await store(leadgen))!;
  await claim(id);
  return create(id, over);
}

const events = (leadId: string) => db().metaConversionEvent.findMany({ where: { leadId }, orderBy: { createdAt: "asc" } });
const leadByMeta = (metaLeadId: string) => db().lead.findFirstOrThrow({ where: { metaLeadId } });

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db().gym.update({ where: { id: g.id }, data: { status: "ACTIVE", currency: "INR" } });
    await db().gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - DAY), currentPeriodEnd: new Date(Date.now() + 30 * DAY) } });
  }
  const loc = await db().location.create({ data: { gymId: w.gymA.id, name: "Main" } });
  deviceA = (await db().accessDevice.create({ data: { gymId: w.gymA.id, locationId: loc.id, serialNumber: "METADEV001", name: "Door" } })).id;
});

beforeEach(async () => {
  await db().metaConversionEvent.deleteMany({});
  await db().metaWebhookEvent.deleteMany({});
  await db().leadActivity.deleteMany({});
  await db().lead.deleteMany({});
  await db().metaConnection.deleteMany({});
  await db().platformPlan.updateMany({ data: { featureMarketing: true } });
  connA = (
    await db().metaConnection.create({
      data: { gymId: w.gymA.id, status: "CONNECTED", pageId: "p-a", pageName: "Gym A Page", pageTokenEnc: "enc-page", userTokenEnc: "enc-user", connectedById: w.staff.ownerA.id, datasetId: "77" },
    })
  ).id;
});

afterAll(disconnectAll);

describe("storing webhook events", () => {
  it("stores a lead event once, for the gym that owns the Page", async () => {
    const id = await store("1001");
    expect(id).toBeTruthy();
    expect(await store("1001")).toBeNull();
    expect(await db().metaWebhookEvent.findMany()).toMatchObject([{ gymId: w.gymA.id, leadgenId: "1001", status: "PENDING" }]);
  });

  it("ignores a Page no gym has connected", async () => {
    expect(await store("1002", "p-unknown")).toBeNull();
    expect(await db().metaWebhookEvent.count()).toBe(0);
  });

  it("stores events as skipped when the plan lacks marketing", async () => {
    await db().platformPlan.updateMany({ data: { featureMarketing: false } });
    await store("1003");
    expect(await db().metaWebhookEvent.findFirst()).toMatchObject({ status: "SKIPPED" });
  });
});

describe("claiming an event", () => {
  it("hands out the Page token once", async () => {
    const id = (await store("1001"))!;
    expect(await claim(id)).toMatchObject([{ gym_id: w.gymA.id, page_token_enc: "enc-page", leadgen_id: "1001", via_import: false }]);
    expect(await claim(id)).toHaveLength(0);
  });

  it("won't hand it out while the gym must reconnect", async () => {
    const id = (await store("1001"))!;
    await db().metaConnection.update({ where: { id: connA }, data: { status: "NEEDS_RECONNECT" } });
    expect(await claim(id)).toHaveLength(0);
  });
});

describe("creating the lead", () => {
  it("app_meta_lead_create is idempotent", async () => {
    expect(await newLead("1001")).toBe("created");
    const lead = await leadByMeta("1001");
    expect(lead).toMatchObject({ gymId: w.gymA.id, source: "FACEBOOK", createdVia: "META", sourceDetail: "New year offer", metaCampaignId: "301", metaTest: false, newNotifiedAt: null });
    expect(await db().leadActivity.findMany({ where: { leadId: lead.id } })).toMatchObject([{ kind: "META_RECEIVED", automatic: true }]);
    // The same Meta lead arriving again (webhook + poll, or Meta resending).
    await db().metaWebhookEvent.deleteMany({});
    expect(await newLead("1001")).toBe("exists");
    expect(await db().lead.count()).toBe(1);
    expect(await db().metaConnection.findUnique({ where: { id: connA } })).toMatchObject({ lastLeadAt: expect.any(Date) });
  });

  it("uses Meta's lead time and the Instagram source", async () => {
    const created = new Date(Date.now() - 3 * DAY);
    await newLead("1001", { created, platform: "ig" });
    expect(await leadByMeta("1001")).toMatchObject({ source: "INSTAGRAM", createdAt: created });
  });

  it("adds history to the open lead with the same phone instead of a second lead", async () => {
    await newLead("1001");
    expect(await newLead("1002")).toBe("repeat");
    expect(await db().lead.count()).toBe(1);
    expect(await db().leadActivity.count({ where: { kind: "META_REPEAT" } })).toBe(1);
  });

  it("marks imported leads as already announced", async () => {
    const id = (await store("1001"))!;
    await db().metaWebhookEvent.update({ where: { id }, data: { viaImport: true } });
    await claim(id);
    await create(id);
    expect((await leadByMeta("1001")).newNotifiedAt).not.toBeNull();
  });

  it("records the WhatsApp agreement at Meta's lead time, so an old imported lead never starts messages", async () => {
    const created = new Date(Date.now() - 3 * DAY);
    await newLead("1001", { created, whatsapp: true });
    expect(await leadByMeta("1001")).toMatchObject({ whatsappUpdates: true, whatsappUpdatesAt: created, whatsappUpdatesSource: "META_FORM" });
    await newLead("1003", { phoneBi: "bi-3" });
    expect(await leadByMeta("1003")).toMatchObject({ whatsappUpdates: false, whatsappUpdatesAt: null, whatsappUpdatesSource: null });
  });

  it("a repeat with the tick moves the agreement to the later time, never back", async () => {
    const first = new Date(Date.now() - 3 * DAY);
    await newLead("1001", { created: first, whatsapp: true });
    await newLead("1002", { created: new Date(first.getTime() - DAY), whatsapp: true });
    expect((await leadByMeta("1001")).whatsappUpdatesAt).toEqual(first);
    const later = new Date(Date.now() - DAY);
    await newLead("1004", { created: later, whatsapp: true });
    expect((await leadByMeta("1001")).whatsappUpdatesAt).toEqual(later);
  });

  it("refuses an event that wasn't claimed", async () => {
    const id = (await store("1001"))!;
    await expect(create(id)).rejects.toThrow();
  });
});

describe("stage events for Meta", () => {
  it("queues lead, then each new stage once", async () => {
    await newLead("1001");
    const lead = await leadByMeta("1001");
    expect(await events(lead.id)).toMatchObject([{ eventName: "lead", status: "PENDING", metaLeadId: "1001" }]);
    await db().lead.update({ where: { id: lead.id }, data: { stage: "CONTACTED" } });
    await db().lead.update({ where: { id: lead.id }, data: { stage: "NEW" } });
    await db().lead.update({ where: { id: lead.id }, data: { stage: "CONTACTED" } });
    expect((await events(lead.id)).map((e) => e.eventName)).toEqual(["lead", "contacted"]);
    await db().lead.update({ where: { id: lead.id }, data: { firstName: "Priya R" } });
    expect(await events(lead.id)).toHaveLength(2);
  });

  it("never sends Lost or test leads", async () => {
    await newLead("1001");
    const lead = await leadByMeta("1001");
    await db().lead.update({ where: { id: lead.id }, data: { stage: "LOST", lostReason: "PRICE" } });
    expect(await events(lead.id)).toHaveLength(1);
    await newLead("1002", { phoneBi: "bi-2", test: true });
    expect(await events((await leadByMeta("1002")).id)).toHaveLength(0);
  });

  it("expires a stage older than six days", async () => {
    await newLead("1001", { created: new Date(Date.now() - 10 * DAY) });
    expect(await events((await leadByMeta("1001")).id)).toMatchObject([{ eventName: "lead", status: "EXPIRED" }]);
  });

  it("sends the joined amount in the gym's currency", async () => {
    await newLead("1001");
    const lead = await leadByMeta("1001");
    const joinedAt = new Date();
    await db().lead.update({ where: { id: lead.id }, data: { stage: "JOINED", joinedAt, joinedAmountMinor: 450000 } });
    expect((await events(lead.id))[1]).toMatchObject({ eventName: "joined", valueMinor: 450000, currency: "INR", eventTime: joinedAt });
  });

  it("is queued when a fingerprint punch records the trial visit", async () => {
    await newLead("1001");
    const lead = await leadByMeta("1001");
    const r = await asApp({ gymId: w.gymA.id, deviceId: deviceA }, (tx) => tx.lead.updateMany({ where: { id: lead.id }, data: { stage: "TRIAL_VISITED", trialVisitedAt: new Date() } }));
    expect(r.count).toBe(1);
    expect((await events(lead.id)).map((e) => e.eventName)).toEqual(["lead", "trial_visited"]);
  });
});

describe("failures and access", () => {
  it("asks the gym to reconnect when Meta refuses the token", async () => {
    const id = (await store("1001"))!;
    await claim(id);
    await anon((tx) => tx.$executeRaw`SELECT app_meta_event_fail(${id}, 'Token expired', NULL, true)`);
    expect(await db().metaWebhookEvent.findUnique({ where: { id } })).toMatchObject({ status: "FAILED", lastError: "Token expired", nextTryAt: null });
    expect(await db().metaConnection.findUnique({ where: { id: connA } })).toMatchObject({ status: "NEEDS_RECONNECT", statusReason: "Token expired" });
  });

  it("skips an event with a reason", async () => {
    const id = (await store("1001"))!;
    await claim(id);
    await anon((tx) => tx.$executeRaw`SELECT app_meta_event_skip(${id}, 'no phone')`);
    expect(await db().metaWebhookEvent.findUnique({ where: { id } })).toMatchObject({ status: "SKIPPED", lastError: "no phone" });
  });

  it("keeps each gym's connection to itself", async () => {
    expect(await asApp({ userId: w.users.ownerB.id, gymId: w.gymB.id }, (tx) => tx.metaConnection.count())).toBe(0);
    expect(await asApp({ userId: w.users.deskA.id, gymId: w.gymA.id }, (tx) => tx.metaConnection.count())).toBe(1);
    expect(await anon((tx) => tx.metaConnection.count())).toBe(0);
    expect(await anon((tx) => tx.metaWebhookEvent.count())).toBe(0);
  });

  it("lets the platform admin see connection status", async () => {
    expect(await asApp({ userId: w.users.superAdmin.id, platformAdmin: true }, (tx) => tx.metaConnection.count())).toBe(1);
  });

  it("records a data-deletion request and finds it by code", async () => {
    await anon((tx) => tx.$executeRaw`SELECT app_meta_deletion_record('hash-1', 'CODE123')`);
    const [row] = await anon((tx) => tx.$queryRaw<{ at: Date | null }[]>`SELECT app_meta_deletion_lookup('CODE123') AS at`);
    expect(row.at).toBeInstanceOf(Date);
    const [none] = await anon((tx) => tx.$queryRaw<{ at: Date | null }[]>`SELECT app_meta_deletion_lookup('NOPE') AS at`);
    expect(none.at).toBeNull();
  });
});
