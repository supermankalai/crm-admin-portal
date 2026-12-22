import { expect, test } from "@playwright/test";
import { loginAndLand } from "./helpers";

/**
 * Home banners (docs/HOME.md): the owner puts a promo banner on the member app's home screen,
 * sees it Live, then switches it off. Front desk can't manage banners.
 */

const OWNER = "owner@irontemple.example";
const DESK = "frontdesk1@irontemple.example";

test.describe("home banners", () => {
  test("owner adds a designed banner, sees it Live, turns it off, and a manager-less desk user can't open the page", async ({ page }) => {
    test.setTimeout(240_000); // the dev server compiles each page on first visit
    const title = `Protein week ${Date.now().toString(36).slice(-5)}`;

    await loginAndLand(page, OWNER, /\/dashboard/);
    await page.getByRole("link", { name: "Home banners", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home banners", level: 1 })).toBeVisible({ timeout: 30_000 });

    await page.getByRole("button", { name: "Add banner" }).first().click();
    await expect(page.getByRole("radio", { name: "Designed for me" })).toBeChecked();
    await page.getByLabel("Label (optional)").fill("This week");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel("Line (optional)").fill("20% off all supplements");
    await page.getByLabel("When tapped").selectOption({ label: "The gym shop" });
    // The preview follows the form.
    await expect(page.getByRole("dialog").getByTestId("banner-preview").getByText(title)).toBeVisible();
    await expect(page.getByRole("dialog").getByTestId("banner-preview").getByText("Shop now")).toBeVisible();
    await page.getByRole("button", { name: "Save banner" }).click();
    await expect(page.getByText("Banner saved.")).toBeVisible({ timeout: 20_000 });

    const row = page.getByRole("listitem").filter({ hasText: title });
    await expect(row.getByText("Live", { exact: true })).toBeVisible();
    const on = row.getByRole("switch", { name: `On: ${title}` });
    await expect(on).toBeChecked();
    await on.click();
    await expect(on).not.toBeChecked({ timeout: 20_000 });
    await expect(on).toBeEnabled({ timeout: 20_000 }); // saved
    await page.reload();
    await expect(page.getByRole("listitem").filter({ hasText: title }).getByText("Off", { exact: true })).toBeVisible({ timeout: 20_000 });

    await page.context().clearCookies();
    await loginAndLand(page, DESK, /\/g\/iron-temple\/dashboard/);
    await expect(page.getByRole("link", { name: "Home banners", exact: true })).toHaveCount(0);
    await page.goto("/g/iron-temple/banners");
    await expect(page.getByRole("heading", { name: /You don't have access/ })).toBeVisible({ timeout: 30_000 });
  });
});
