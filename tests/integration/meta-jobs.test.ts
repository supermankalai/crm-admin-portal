import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { MetaInsightRow } from "@/server/meta/graph";
import { generateGymNotifications } from "@/server/notifications";
import { ValidationError } from "@/server/errors";
import { runMetaJobs } from "@/server/services/marketing/meta/jobs";
import { refreshSpend } from "@/server/services/marketing/meta/spend";
import { metaTokens } from "@/server/services/marketing/meta/tokens";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { FakeMetaGraph, metaLead } from "../support/fake-meta";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** The jobs worker's Meta work (docs/MARKETING_META.md D4–D8): import, poll, retry, send stages, sync spend, alert. */

let w: World;
let graph: FakeMetaGraph;
let connId = "";
let owner: TenantContext;
const db = () => getOwnerDb();
const DAY = 86_400_000;
const HOUR = 3_600_000;

const ago = (ms: number) => new Date(Date.now() - ms);
const leads = () => db().lead.findMany({ where: { gymId: w.gymA.id }, orderBy: { createdAt: "asc" } });
const conn = () => db().metaConnection.findUniqueOrThrow({ where: { id: connId } });

function insight(date: string, adId: string, spend: string, campaign = "301"): MetaInsightRow {
  return { date_start: date, ad_id: adId, ad_name: `Ad ${adId}`, adset_id: "401", adset_name: "Set", campaign_id: campaign, campaign_name: `Campaign ${campaign}`, spend, impressions: "1000", clicks: "40", actions: [{ action_type: "lead", value: "3" }], account_currency: "INR" };
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: "Asia/Kolkata", currency: "INR" } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: ago(DAY), currentPeriodEnd: new Date(Date.now() + 30 * DAY) } });
  owner = (await resolveTenant({ ...w.users.ownerA, isSuperAdmin: false }, "gym-a"))!;
});

beforeEach(async () => {
  graph = new FakeMetaGraph();
  graph.forms.set("111", [{ id: "900", name: "New year offer", status: "ACTIVE" }]);
  await db().notification.deleteMany({});
  await db().metaAdSpendDaily.deleteMany({});
  await db().metaConversionEvent.deleteMany({});
  await db().metaWebhookEvent.deleteMany({});
  await db().leadActivity.deleteMany({});
  await db().lead.deleteMany({});
  await db().metaLeadForm.deleteMany({});
  await db().metaConnection.deleteMany({});
  await db().platformPlan.updateMany({ data: { featureMarketing: true } });
  const c = await db().metaConnection.create({
    data: { gymId: w.gymA.id, status: "CONNECTED", pageId: "111", pageName: "Gym A", connectedById: w.staff.ownerA.id, adAccountId: "act_555", adAccountCurrency: "INR", datasetId: "777", connectedAt: ago(2 * HOUR), lastPollAt: new Date(), lastSpendSyncAt: new Date() },
  });
  connId = c.id;
  const t = metaTokens(w.gymA.id, c.id);
  await db().metaConnection.update({ where: { id: c.id }, data: { pageTokenEnc: t.encPage("page-token"), userTokenEnc: t.encUser("user-token") } });
  await db().metaLeadForm.create({ data: { gymId: w.gymA.id, id: "900", connectionId: c.id, name: "New year offer", status: "ACTIVE" } });
});

afterAll(disconnectAll);

describe("connect-time import", () => {
  it("brings in the last 30 days quietly, once", async () => {
    await db().metaConnection.update({ where: { id: connId }, data: { importFrom: ago(30 * DAY) } });
    graph.leads.set("2001", metaLead("2001", { created_time: ago(5 * DAY).toISOString(), phone: "+919800000001" }));
    graph.leads.set("2002", metaLead("2002", { created_time: ago(1 * DAY).toISOString(), phone: "+919800000002" }));
    graph.leads.set("2003", metaLead("2003", { created_time: ago(40 * DAY).toISOString(), phone: "+919800000003" }));
    const r = await runMetaJobs(db(), graph);
    expect(r.imported).toBe(2);
    const got = await leads();
    expect(got.map((l) => l.metaLeadId)).toEqual(["2001", "2002"]);
    expect(got.every((l) => l.newNotifiedAt !== null)).toBe(true);
    expect((await conn()).importFrom).toBeNull();
    // Old stages aren't sent: the 5-day-old lead's event is still fresh enough, a 40-day one never existed.
    await runMetaJobs(db(), graph);
    expect(await leads()).toHaveLength(2);
  });
});

describe("hourly safety net", () => {
  it("picks up a lead whose webhook never came", async () => {
    await db().metaConnection.update({ where: { id: connId }, data: { lastPollAt: ago(2 * HOUR) } });
    graph.leads.set("2001", metaLead("2001", { created_time: ago(HOUR).toISOString() }));
    expect((await runMetaJobs(db(), graph)).polled).toBe(1);
    expect(await leads()).toHaveLength(1);
    expect((await leads())[0].newNotifiedAt).toBeNull();
    expect((await db().metaLeadForm.findFirstOrThrow()).newestLeadAt).not.toBeNull();
  });

  it("poll after webhook adds nothing", async () => {
    await db().metaConnection.update({ where: { id: connId }, data: { lastPollAt: ago(2 * HOUR) } });
    graph.leads.set("2001", metaLead("2001", { created_time: ago(HOUR).toISOString() }));
    await runMetaJobs(db(), graph);
    await db().metaConnection.update({ where: { id: connId }, data: { lastPollAt: ago(2 * HOUR) } });
    await db().metaLeadForm.updateMany({ data: { newestLeadAt: null } });
    await runMetaJobs(db(), graph);
    expect(await leads()).toHaveLength(1);
  });

  it("doesn't poll again within the hour", async () => {
    graph.leads.set("2001", metaLead("2001", { created_time: ago(HOUR).toISOString() }));
    expect((await runMetaJobs(db(), graph)).polled).toBe(0);
    expect(graph.calls).not.toContain("listFormLeads");
  });
});

describe("retries", () => {
  it("retries a failed event when it's due", async () => {
    graph.leads.set("2001", metaLead("2001"));
    await db().metaWebhookEvent.create({ data: { gymId: w.gymA.id, leadgenId: "2001", pageId: "111", status: "FAILED", attempts: 1, nextTryAt: ago(1000) } });
    expect((await runMetaJobs(db(), graph)).retried).toBe(1);
    expect(await db().metaWebhookEvent.findFirst()).toMatchObject({ status: "DONE" });
  });

  it("frees an event stuck mid-processing", async () => {
    graph.leads.set("2001", metaLead("2001"));
    await db().metaWebhookEvent.create({ data: { gymId: w.gymA.id, leadgenId: "2001", pageId: "111", status: "PROCESSING", attempts: 1, nextTryAt: ago(60_000) } });
    await runMetaJobs(db(), graph);
    expect(await db().metaWebhookEvent.findFirst()).toMatchObject({ status: "DONE" });
  });
});

async function metaLeadRow(metaLeadId: string, over: object = {}) {
  return db().lead.create({ data: { gymId: w.gymA.id, firstName: "P", phoneEnc: "x", phoneBlindIndex: `bi-${metaLeadId}`, source: "FACEBOOK", createdVia: "META", metaLeadId, ...over } });
}

describe("sending stages to Meta", () => {
  it("sends due stages in one batch, exactly as Meta expects", async () => {
    const a = await metaLeadRow("1234567890123456789");
    await metaLeadRow("2002");
    await db().lead.update({ where: { id: a.id }, data: { stage: "JOINED", joinedAt: new Date(), joinedAmountMinor: 450000 } });
    const r = await runMetaJobs(db(), graph);
    expect(r.sent).toBe(3);
    expect(graph.sent).toHaveLength(1);
    expect(graph.sent[0]).toMatchObject({ datasetId: "777", token: "user-token" });
    const joined = graph.sent[0].events.find((e) => e.event_name === "joined")!;
    expect(joined).toMatchObject({ action_source: "system_generated", user_data: { lead_id: "1234567890123456789" }, custom_data: { event_source: "crm", lead_event_source: "GymPilot", value: 4500, currency: "INR" } });
    expect(typeof joined.event_time).toBe("number");
    expect(await db().metaConversionEvent.count({ where: { status: "SENT" } })).toBe(3);
  });

  it("waits while no dataset is chosen, and expires stale stages", async () => {
    await db().metaConnection.update({ where: { id: connId }, data: { datasetId: null } });
    const l = await metaLeadRow("2001");
    await db().metaConversionEvent.updateMany({ where: { leadId: l.id }, data: { eventTime: ago(7 * DAY) } });
    await metaLeadRow("2002");
    await runMetaJobs(db(), graph);
    expect(graph.sent).toHaveLength(0);
    expect((await db().metaConversionEvent.findMany({ orderBy: { eventTime: "asc" } })).map((e) => e.status)).toEqual(["EXPIRED", "PENDING"]);
  });

  it("pauses on a refused token and sends after reconnecting", async () => {
    await metaLeadRow("2001");
    graph.failWith = FakeMetaGraph.error(190);
    await runMetaJobs(db(), graph);
    expect((await conn()).status).toBe("NEEDS_RECONNECT");
    expect(await db().metaConversionEvent.findFirst()).toMatchObject({ status: "FAILED", attempts: 1 });
    graph.failWith = null;
    await db().metaConnection.update({ where: { id: connId }, data: { status: "CONNECTED" } });
    await runMetaJobs(db(), graph);
    expect(await db().metaConversionEvent.findFirst()).toMatchObject({ status: "SENT" });
  });
});

describe("ad spend", () => {
  it("stores daily spend per ad and replaces it on the next sync", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - DAY).toISOString().slice(0, 10);
    graph.insights = [insight(today, "501", "1200.50"), insight(today, "502", "300"), insight(yesterday, "501", "999.99"), insight(yesterday, "502", "0")];
    await db().metaConnection.update({ where: { id: connId }, data: { lastSpendSyncAt: null } });
    expect((await runMetaJobs(db(), graph)).spendSynced).toBe(4);
    expect(await db().metaAdSpendDaily.aggregate({ _sum: { spendMinor: true } })).toEqual({ _sum: { spendMinor: 120050 + 30000 + 99999 } });
    expect(await db().metaAdSpendDaily.findFirst({ where: { adId: "501" } })).toMatchObject({ currency: "INR", metaLeads: 3, impressions: 1000, campaignName: "Campaign 301" });
    graph.insights = [insight(today, "501", "1500")];
    await db().metaConnection.update({ where: { id: connId }, data: { lastSpendSyncAt: null } });
    await runMetaJobs(db(), graph);
    expect(await db().metaAdSpendDaily.count()).toBe(1);
    // Synced tonight already: not again until tomorrow night.
    expect((await runMetaJobs(db(), graph)).spendSynced).toBe(0);
  });

  it("lets owners refresh, but not twice in ten minutes", async () => {
    graph.insights = [insight(new Date().toISOString().slice(0, 10), "501", "100")];
    await refreshSpend(owner, graph);
    expect(await db().metaAdSpendDaily.count()).toBe(1);
    await expect(refreshSpend(owner, graph)).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("reconnect alert", () => {
  it("tells owners once when Meta needs reconnecting", async () => {
    await db().metaConnection.update({ where: { id: connId }, data: { status: "NEEDS_RECONNECT", statusChangedAt: new Date() } });
    await db().$transaction((tx) => generateGymNotifications(tx, w.gymA.id));
    await db().$transaction((tx) => generateGymNotifications(tx, w.gymA.id));
    const sent = await db().notification.findMany({ where: { type: "META_RECONNECT" } });
    expect(sent.map((n) => n.recipientUserId)).toEqual([w.users.ownerA.id]);
  });
});

describe("plan without marketing", () => {
  it("leaves the gym alone", async () => {
    await db().platformPlan.updateMany({ data: { featureMarketing: false } });
    await db().metaConnection.update({ where: { id: connId }, data: { lastPollAt: null, lastSpendSyncAt: null } });
    await metaLeadRow("2001");
    const r = await runMetaJobs(db(), graph);
    expect(r).toMatchObject({ polled: 0, sent: 0, spendSynced: 0 });
    expect(graph.calls).toEqual([]);
  });
});

describe("review fixes", () => {
  it("a lead that arrived while reconnecting comes in after reconnect", async () => {
    graph.leads.set("2001", metaLead("2001"));
    await db().metaConnection.update({ where: { id: connId }, data: { status: "NEEDS_RECONNECT" } });
    await db().metaWebhookEvent.create({ data: { gymId: w.gymA.id, leadgenId: "2001", pageId: "111", status: "PENDING", nextTryAt: ago(5 * 60_000), receivedAt: ago(5 * 60_000) } });
    await runMetaJobs(db(), graph);
    expect(await leads()).toHaveLength(0);
    await db().metaConnection.update({ where: { id: connId }, data: { status: "CONNECTED" } });
    await runMetaJobs(db(), graph);
    expect(await leads()).toHaveLength(1);
  });

  it("the poll picks up a stored event nobody processed", async () => {
    graph.leads.set("2001", metaLead("2001", { created_time: ago(30 * 60_000).toISOString() }));
    await db().metaWebhookEvent.create({ data: { gymId: w.gymA.id, leadgenId: "2001", pageId: "111", status: "PENDING", nextTryAt: new Date(), receivedAt: new Date() } });
    await db().metaConnection.update({ where: { id: connId }, data: { lastPollAt: ago(2 * HOUR) } });
    await runMetaJobs(db(), graph);
    expect(await leads()).toHaveLength(1);
  });

  it("a refused token in the spend sync asks for reconnecting", async () => {
    await db().metaConnection.update({ where: { id: connId }, data: { lastSpendSyncAt: null } });
    graph.failOn = "adInsights";
    graph.failWith = FakeMetaGraph.error(200);
    await runMetaJobs(db(), graph);
    expect((await conn()).status).toBe("NEEDS_RECONNECT");
  });

  it("Refresh now with a refused token asks for reconnecting", async () => {
    graph.failWith = FakeMetaGraph.error(190);
    await expect(refreshSpend(owner, graph)).rejects.toBeInstanceOf(ValidationError);
    expect((await conn()).status).toBe("NEEDS_RECONNECT");
  });

  it("a failing spend sync isn't retried every minute", async () => {
    await db().metaConnection.update({ where: { id: connId }, data: { lastSpendSyncAt: null } });
    graph.failOn = "adInsights";
    graph.failWith = FakeMetaGraph.error(2, 500);
    await runMetaJobs(db(), graph);
    await runMetaJobs(db(), graph);
    expect(graph.calls.filter((c) => c === "adInsights")).toHaveLength(1);
  });

  it("a failing poll waits for the next hour, and one bad form doesn't block the others", async () => {
    graph.forms.set("111", [{ id: "900", name: "A", status: "ACTIVE" }, { id: "901", name: "B", status: "ACTIVE" }]);
    graph.leads.set("2001", metaLead("2001", { form_id: "901", created_time: ago(30 * 60_000).toISOString() }));
    const real = graph.listFormLeads.bind(graph);
    graph.listFormLeads = async (formId, token, since) => {
      if (formId === "900") throw FakeMetaGraph.error(2, 500);
      return real(formId, token, since);
    };
    await db().metaConnection.update({ where: { id: connId }, data: { lastPollAt: ago(2 * HOUR) } });
    await runMetaJobs(db(), graph);
    expect(await leads()).toHaveLength(1);
    const listed = graph.calls.filter((c) => c === "listLeadForms").length;
    await runMetaJobs(db(), graph);
    expect(graph.calls.filter((c) => c === "listLeadForms")).toHaveLength(listed);
  });

  it("one event Meta rejects doesn't hold back the rest of the batch", async () => {
    await metaLeadRow("2001");
    await metaLeadRow("2002");
    await metaLeadRow("2003");
    graph.rejectLeadIds.add("2002");
    await runMetaJobs(db(), graph);
    const events = await db().metaConversionEvent.findMany({ orderBy: { metaLeadId: "asc" } });
    expect(events.map((e) => e.status)).toEqual(["SENT", "FAILED", "SENT"]);
    expect(events[1].nextTryAt).not.toBeNull();
  });

  it("keeps retrying a stage event until it's too old to send", async () => {
    await metaLeadRow("2001");
    await db().metaConversionEvent.updateMany({ data: { status: "FAILED", attempts: 8, nextTryAt: ago(1000), eventTime: ago(2 * DAY), createdAt: ago(2 * DAY) } });
    graph.failWith = FakeMetaGraph.error(2, 500);
    await runMetaJobs(db(), graph);
    expect((await db().metaConversionEvent.findFirstOrThrow()).nextTryAt).not.toBeNull();
  });

  it("forgets abandoned connect windows (they hold a Meta token)", async () => {
    await db().metaConnectPending.create({ data: { gymId: w.gymA.id, userId: w.users.ownerA.id, dataEnc: "x", expiresAt: ago(1000) } });
    await runMetaJobs(db(), graph);
    expect(await db().metaConnectPending.count()).toBe(0);
  });
});
