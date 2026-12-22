import { expect, test } from "@playwright/test";

// Member app invite emails link to /app/invite/<token>. On a phone without the app taking the
// link, it opens in the browser: the page must hand the token to the app, not 404.
test("a member app invite link opened in a browser offers the app and shows the code", async ({ page }) => {
  const token = "HFe1heEet3G1RJ06cu5H0Ba1ui9th7b8MNaSwVfiUFU";
  const response = await page.goto(`/app/invite/${token}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Open the GymPilot app" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open in the GymPilot app" })).toHaveAttribute("href", `fitcrm://app/invite/${token}`);
  await expect(page.getByText(token)).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy code" })).toBeVisible();
});
