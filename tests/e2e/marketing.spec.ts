import { expect, test } from "@playwright/test";
import { loginAndLand } from "./helpers";

/**
 * Marketing (docs/MARKETING.md): the join page brings in a lead, front desk books a free trial,
 * and selling a membership marks the lead Joined on its own. (Trial visits are tracked from
 * check-ins in the app and on fingerprint devices: covered by the integration tests.)
 */

const OWNER = "owner@irontemple.example";
const DESK = "frontdesk1@irontemple.example";
const TRAINER = "trainer1@irontemple.example";

test.describe("marketing", () => {
  test("join page → lead → free trial → sale marks the lead Joined", async ({ page, browser }) => {
    test.setTimeout(240_000); // the dev server compiles each page on first visit
    const s = Date.now().toString(36).slice(-6);
    const name = `Join Tester${s}`;
    const phone = `9${String(Date.now()).slice(-9)}`;

    // The owner opens the join page.
    await loginAndLand(page, OWNER, /\/dashboard/);
    await page.getByRole("navigation", { name: "Main menu" }).getByRole("link", { name: "Grow" }).click();
    await expect(page.getByRole("heading", { name: "Leads", level: 1 })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("navigation", { name: "Grow pages" }).getByRole("link", { name: "Lead forms" }).click();
    await expect(page.getByRole("heading", { name: "Lead forms", level: 1 })).toBeVisible({ timeout: 30_000 });
    const open = page.getByLabel(/Join page is open/);
    if (!(await open.isChecked())) {
      await open.check();
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Saved.")).toBeVisible();
    }

    // A visitor (signed out) books from an Instagram link.
    const visitor = await browser.newContext();
    const v = await visitor.newPage();
    await v.goto("/join/iron-temple?src=ig&c=e2e");
    await expect(v.getByRole("heading", { name: "Book your free trial" })).toBeVisible({ timeout: 30_000 });
    await v.getByLabel("Your name").fill(name);
    await v.getByLabel("Mobile number").fill(phone);
    await v.getByRole("button", { name: "Book my free trial" }).click();
    await expect(v.getByText("Thanks! We'll message you soon.")).toBeVisible({ timeout: 20_000 });
    await visitor.close();

    // Front desk finds the lead and books the trial.
    const deskCtx = await browser.newContext();
    const desk = await deskCtx.newPage();
    await loginAndLand(desk, DESK, /\/dashboard/);
    await desk.goto(`/g/iron-temple/marketing/leads?view=list&q=${encodeURIComponent(`Tester${s}`)}`);
    await desk.getByRole("link", { name }).click();
    await expect(desk.getByRole("heading", { name, level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(desk.getByText(/Instagram, e2e/)).toBeVisible();
    await desk.getByRole("button", { name: "Book trial" }).click();
    await desk.getByRole("button", { name: "Book free trial" }).click();
    await expect(desk.getByText(/Free trial booked until/)).toBeVisible({ timeout: 20_000 });
    await expect(desk.locator('[aria-label="Stage"] [aria-current="step"]')).toHaveText("Trial booked");

    // Selling a membership marks the lead Joined without anyone touching the lead.
    const leadUrl = desk.url();
    await desk.getByRole("link", { name: "Sell membership" }).click();
    const monthly = await desk.locator("#planId option", { hasText: "Monthly Standard" }).first().getAttribute("value");
    await desk.getByLabel("Plan").selectOption(monthly!);
    await desk.getByLabel("Paid in full now").check();
    await desk.getByRole("button", { name: "Sell membership" }).click();
    await expect(desk).toHaveURL(/\/invoices\//, { timeout: 20_000 });
    await desk.goto(leadUrl);
    await expect(desk.locator('[aria-label="Stage"] [aria-current="step"]')).toHaveText("Joined", { timeout: 20_000 });
    await expect(desk.getByRole("list", { name: "Lead history" }).getByRole("listitem").filter({ hasText: "automatic" }).filter({ hasText: "Joined" }).first()).toBeVisible();
    await deskCtx.close();

    // The owner's Leads page counts it.
    await page.goto("/g/iron-temple/marketing");
    await expect(page.getByText("Where leads come from")).toBeVisible({ timeout: 30_000 });
    // Exact: the lead board's cards also name their source.
    await expect(page.getByRole("link", { name: "Instagram", exact: true })).toBeVisible();
  });

  test("trainers don't see marketing", async ({ page }) => {
    await loginAndLand(page, TRAINER, /\/dashboard/);
    await expect(page.getByRole("navigation", { name: "Main menu" }).getByRole("link", { name: "Grow" })).toHaveCount(0);
    await page.goto("/g/iron-temple/marketing");
    await expect(page.getByRole("heading", { name: /You don't have access to marketing/ })).toBeVisible({ timeout: 30_000 });
  });
});
