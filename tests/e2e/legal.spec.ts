import { expect, test } from "@playwright/test";

/**
 * Public legal links (src/app/(legal)/): the sign-in and sign-up pages link to the privacy policy,
 * the terms and the account deletion page, which anyone can open without signing in
 * (Google Play needs that deletion URL).
 */

test.describe("legal links", () => {
  test("sign-in and sign-up link to privacy, terms and account deletion, and the deletion page is public", async ({ page }) => {
    test.setTimeout(180_000); // the dev server compiles each page on first visit

    for (const path of ["/login", "/signup"]) {
      await page.goto(path);
      const footer = page.getByRole("navigation", { name: "Legal" });
      await expect(footer.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/privacy", { timeout: 60_000 });
      await expect(footer.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
      await expect(footer.getByRole("link", { name: "Delete your account" })).toHaveAttribute("href", "/delete-account");
    }

    await page.getByRole("navigation", { name: "Legal" }).getByRole("link", { name: "Delete your account" }).click();
    await expect(page).toHaveURL(/\/delete-account$/);
    await expect(page.getByRole("heading", { name: "Delete your account and data", level: 1 })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("heading", { name: "Gym members" })).toBeVisible();
    await expect(page.getByText("More → My details → Delete my account")).toBeVisible();
    await expect(page.getByRole("link", { name: "privacy@aatralx.com" }).first()).toHaveAttribute("href", /^mailto:privacy@aatralx\.com/);
    // The shared legal footer links here too.
    await expect(page.locator("footer").getByRole("link", { name: "Delete your account" })).toBeVisible();
  });
});
