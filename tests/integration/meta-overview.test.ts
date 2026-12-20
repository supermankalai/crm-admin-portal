import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { toDateString } from "@/domain/dates";
import { metaStatus } from "@/server/services/marketing/meta/connect";
import { metaOverview } from "@/server/services/marketing/meta/overview";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** What the ads cost and what they brought in (docs/MARKETING_META.md D7, Screens → Overview). */

let w: World;
let owner: TenantContext;
let desk: TenantContext;
const db = () => getOwnerDb();
const DAY = 86_400_000;
const u = (x: { id: string; name: string; email: string }) => ({ ...x, isSuperAdmin: false });
const ago = (ms: number) => new Date(Date.now() - ms);
let n = 0;

function spend(campaignId: string, spendMinor: number, daysAgo = 1) {
  return {
    gymId: w.gymA.id, date: new Date(`${toDateString(ago(daysAgo * DAY))}T00:00:00Z`), adId: `ad-${campaignId}-${daysAgo}`, adName: "Ad", adsetId: "401", adsetName: "Set",
    campaignId, campaignName: `Campaign ${campaignId}`, spendMinor, currency: "INR", impressions: 1000, clicks: 10, metaLeads: 2,
  };
}

function lead(campaignId: string, over: object = {}) {
  n++;
  return db().lead.create({
    data: { gymId: w.gymA.id, firstName: `L${n}`, phoneEnc: "x", phoneBlindIndex: `bi-${n}`, source: "FACEBOOK", createdVia: "META", metaLeadId: `${9000 + n}`, metaCampaignId: campaignId, metaCampaignName: `Campaign ${campaignId}`, createdAt: ago(2 * DAY), ...over },
  });
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", currency: "INR" } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: ago(DAY), currentPeriodEnd: new Date(Date.now() + 30 * DAY) } });
  owner = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
});

beforeEach(async () => {
  await db().metaAdSpendDaily.deleteMany({});
  await db().metaConversionEvent.deleteMany({});
  await db().leadActivity.deleteMany({});
  await db().lead.deleteMany({});
  await db().metaConnection.deleteMany({});
});

afterAll(disconnectAll);

async function seed() {
  await db().metaConnection.create({ data: { gymId: w.gymA.id, pageId: "111", pageName: "Gym A", connectedById: w.staff.ownerA.id, adAccountId: "act_555", adAccountCurrency: "INR" } });
  await db().metaAdSpendDaily.createMany({ data: [spend("301", 1_120_000), spend("302", 720_000), spend("301", 50_000, 40)] });
  await lead("301", { stage: "JOINED", joinedAt: ago(DAY), joinedAmountMinor: 450_000, trialVisitedAt: ago(DAY) });
  await lead("301", { stage: "CONTACTED" });
  await lead("302");
  await lead("301", { metaTest: true, stage: "CONTACTED" });
  await lead("303", { createdAt: ago(40 * DAY) });
}

describe("metaOverview", () => {
  it("adds up spend, the funnel and each campaign", async () => {
    await seed();
    const o = await metaOverview(owner, { days: 30 });
    expect(o).toMatchObject({ connected: true, currency: "INR", currencyDiffers: false, spendMinor: 1_840_000, funnel: { leads: 3, contacted: 2, trialVisits: 1, joined: 1 } });
    expect(o.costPerLeadMinor).toBe(Math.round(1_840_000 / 3));
    expect(o.costPerJoinMinor).toBe(1_840_000);
    expect(o.revenueOverSpend).toBeCloseTo(450_000 / 1_840_000);
    expect(o.campaigns.map((c) => [c.campaignId, c.spendMinor, c.leads, c.joined])).toEqual([
      ["301", 1_120_000, 2, 1],
      ["302", 720_000, 1, 0],
    ]);
    expect(o.campaigns[0]).toMatchObject({ name: "Campaign 301", costPerJoinMinor: 1_120_000, revenueMinor: 450_000 });
  });

  it("hides money from front desk", async () => {
    await seed();
    const o = await metaOverview(desk, { days: 30 });
    expect(o).toMatchObject({ spendMinor: null, costPerLeadMinor: null, costPerJoinMinor: null, revenueOverSpend: null, funnel: { leads: 3 } });
    expect(o.campaigns.every((c) => c.spendMinor === null && c.costPerJoinMinor === null && c.revenueMinor === null)).toBe(true);
  });

  it("shows nothing for a gym that never connected", async () => {
    const o = await metaOverview(owner, { days: 30 });
    expect(o).toMatchObject({ connected: false, spendMinor: 0, funnel: { leads: 0, contacted: 0, trialVisits: 0, joined: 0 }, campaigns: [] });
  });

  it("flags an ad account billed in another currency", async () => {
    await seed();
    await db().metaConnection.updateMany({ data: { adAccountCurrency: "USD" } });
    const o = await metaOverview(owner, { days: 30 });
    expect(o).toMatchObject({ currency: "USD", currencyDiffers: true, revenueOverSpend: null });
  });
});

describe("metaStatus", () => {
  it("counts this week's leads and sends", async () => {
    await seed();
    const s = await metaStatus(owner);
    expect(s.connection).toMatchObject({ pageName: "Gym A" });
    expect(s.connection).not.toHaveProperty("pageTokenEnc");
    expect(s.counts.leadsThisWeek).toBe(3);
  });
});
