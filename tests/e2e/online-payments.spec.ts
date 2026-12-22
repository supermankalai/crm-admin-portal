import { expect, test } from "@playwright/test";
import { testDb } from "./db";
import { loginAndLand } from "./helpers";

/**
 * Online plan payments, staff side (docs/ONLINE_PAYMENTS.md). The seed connects Iron Temple with
 * made-up test keys (switch off), ticks its longest plan "Sell online" and leaves one open purchase.
 */

const OWNER = "owner@irontemple.example";

type Row = Record<string, string>;
const one = (sql: string) => testDb(async (db, schema) => (await db.query(sql.replaceAll("$S", `"${schema}"`))).rows[0] as Row);

test.describe("online payments", () => {
  test("owner sees the Razorpay settings, ticks a plan Sell online, and finds the Online purchases tab", async ({ page }) => {
    test.setTimeout(240_000); // the dev server compiles each page on first visit

    await loginAndLand(page, OWNER, /\/dashboard/);
    await page.goto("/g/iron-temple/settings?tab=online-payments");
    await expect(page.getByText("Razorpay account", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/^Test mode: no real money is taken/)).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Webhook address" })).toHaveValue(/\/api\/razorpay\/webhook\/[a-z0-9]+$/);
    await expect(page.getByRole("switch", { name: "Members can pay online" })).not.toBeChecked();

    const plan = await one(`SELECT p.name FROM $S."MembershipPlan" p JOIN $S."Gym" g ON g.id = p."gymId"
                            WHERE g.slug = 'iron-temple' AND p."sellOnline" = false AND p."isActive" AND p."deletedAt" IS NULL AND p.type <> 'TRIAL' AND p."priceMinor" >= 100
                            ORDER BY p.name LIMIT 1`);
    await page.goto("/g/iron-temple/plans");
    const row = page.getByRole("row").filter({ has: page.getByText(plan.name, { exact: true }) });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await expect(row.getByText("Online", { exact: true })).toHaveCount(0);
    await row.getByRole("button", { name: `Edit ${plan.name}` }).click();
    await page.getByRole("dialog").getByLabel("Sell online").check();
    await page.getByRole("dialog").getByRole("button", { name: "Save plan" }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 20_000 });
    await expect(row.getByText("Online", { exact: true })).toBeVisible({ timeout: 20_000 });

    await page.goto("/g/iron-temple/payments");
    await page.getByRole("link", { name: "Online purchases" }).click();
    await expect(page).toHaveURL(/view=online/);
    await expect(page.getByText("Waiting for payment").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Check now" }).first()).toBeVisible();
  });
});
