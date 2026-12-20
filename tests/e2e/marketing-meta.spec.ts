import { expect, test } from "@playwright/test";
import { testDb } from "./db";
import { loginAndLand } from "./helpers";

/**
 * Marketing part 2 (docs/MARKETING_META.md): a gym connected to Meta sees its Page, ad spend per
 * campaign and lead-ad leads with the stages sent to Meta. Talking to Meta itself is covered by the
 * integration tests with a fake Graph API; here the connection is arranged in the database.
 */

const OWNER = "owner@irontemple.example";
const CAMPAIGN = "E2E New Year Offer";

let leadId = "";
let leadName = "";

test.beforeAll(async () => {
  await testDb(async (db, schema) => {
    await db.query(`SET search_path = "${schema}"`);
    const { rows: gyms } = await db.query<{ id: string; owner: string }>(
      `SELECT g.id, s.id AS owner FROM "Gym" g JOIN "StaffMember" s ON s."gymId" = g.id AND s.role = 'OWNER' WHERE g.slug = 'iron-temple' LIMIT 1`
    );
    const gym = gyms[0];
    await db.query(
      `INSERT INTO "MetaConnection" (id, "gymId", status, "pageId", "pageName", "connectedById", "adAccountId", "adAccountName", "adAccountCurrency", "datasetId", "datasetName", "lastPollAt", "lastSpendSyncAt", "updatedAt")
       VALUES ('e2e-meta-conn', $1, 'CONNECTED', '1234500001', 'Iron Temple Fitness Page', $2, 'act_9876', 'Iron Temple Ads', 'INR', '5550001', 'Iron Temple dataset', now(), now(), now())
       ON CONFLICT ("gymId") DO UPDATE SET status = 'CONNECTED', "pageName" = EXCLUDED."pageName"`,
      [gym.id, gym.owner]
    );
    await db.query(
      `INSERT INTO "MetaAdSpendDaily" ("gymId", date, "adId", "adName", "adsetId", "adsetName", "campaignId", "campaignName", "spendMinor", currency, impressions, clicks, "metaLeads", "updatedAt")
       VALUES ($1, current_date - 1, '7001', 'Reel ad', '6001', 'Women 25-40', '5001', $2, 1120000, 'INR', 40000, 900, 12, now())
       ON CONFLICT DO NOTHING`,
      [gym.id, CAMPAIGN]
    );
    // A seeded lead becomes a lead-ad lead (its phone stays properly encrypted).
    const { rows: leads } = await db.query<{ id: string; firstName: string; lastName: string }>(
      `SELECT id, "firstName", "lastName" FROM "Lead" WHERE "gymId" = $1 AND ("metaLeadId" = '1234567890123456789' OR (stage = 'CONTACTED' AND "metaLeadId" IS NULL))
        ORDER BY ("metaLeadId" IS NULL), "createdAt" LIMIT 1`,
      [gym.id]
    );
    const lead = leads[0];
    leadId = lead.id;
    leadName = `${lead.firstName} ${lead.lastName}`.trim();
    await db.query(
      `UPDATE "Lead" SET source = 'FACEBOOK', "createdVia" = 'META', "metaLeadId" = '1234567890123456789', "metaFormId" = '8001', "metaAdId" = '7001', "metaAdsetId" = '6001',
              "metaCampaignId" = '5001', "metaCampaignName" = $2, "metaPlatform" = 'fb', "createdAt" = now() - interval '2 days' WHERE id = $1`,
      [lead.id, CAMPAIGN]
    );
    await db.query(
      `INSERT INTO "MetaConversionEvent" (id, "gymId", "leadId", "metaLeadId", "eventName", "eventTime", status, attempts, "sentAt")
       VALUES ('e2e-meta-ev', $1, $2, '1234567890123456789', 'lead', now() - interval '2 days', 'SENT', 1, now()) ON CONFLICT DO NOTHING`,
      [gym.id, lead.id]
    );
  });
});

test.describe("marketing: Meta ads", () => {
  test("connected gym sees its Page, ad spend and lead-ad leads", async ({ page }) => {
    test.setTimeout(240_000); // the dev server compiles each page on first visit
    await loginAndLand(page, OWNER, /\/dashboard/);

    await page.goto("/g/iron-temple/marketing/meta");
    await expect(page.getByRole("heading", { name: "Meta ads", level: 1 })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Iron Temple Fitness Page")).toBeVisible();
    await expect(page.locator("span", { hasText: /^Connected$/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Disconnect" })).toBeVisible();

    await page.getByRole("link", { name: "Overview" }).click();
    await expect(page.getByText("Facebook & Instagram ads")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Ad spend", { exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: CAMPAIGN })).toBeVisible();

    await page.goto(`/g/iron-temple/marketing/leads/${leadId}`);
    await expect(page.getByRole("heading", { name: leadName, level: 1 })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Facebook lead ad")).toBeVisible();
    await expect(page.getByRole("list", { name: "Sent to Meta" })).toContainText("Lead");
  });

  test("public Meta endpoints", async ({ page, request }) => {
    const hook = await request.post("/api/meta/webhook", { data: { object: "page", entry: [] } });
    expect(hook.status()).toBe(401);
    const del = await request.post("/api/meta/data-deletion", { form: { signed_request: "bad.request" } });
    expect(del.status()).toBe(401);
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { name: /privacy/i, level: 1 })).toBeVisible({ timeout: 60_000 });
    await page.goto("/meta/deletion?code=AAAAAAAAAAAA");
    await expect(page.getByText("We couldn't find a request with the code AAAAAAAAAAAA.")).toBeVisible({ timeout: 60_000 });
  });
});
