import { expect, test } from "@playwright/test";
import { testDb } from "./db";
import { loginAndLand } from "./helpers";

type Row = Record<string, string>;
const one = (sql: string) => testDb(async (db, schema) => (await db.query(sql.replaceAll("$S", `"${schema}"`))).rows[0] as Row);

const LOCAL_TODAY = "(now() AT TIME ZONE 'Asia/Kolkata')::date";

test.describe("payments", () => {
  test("front desk records a payment on an overdue invoice; it leaves the overdue list", async ({ page }) => {
    const invoice = await one(`SELECT i.id, i.number FROM $S."Invoice" i JOIN $S."Gym" g ON g.id = i."gymId"
                                WHERE g.slug = 'iron-temple' AND i.status = 'OPEN' AND i."dueDate" < ${LOCAL_TODAY} ORDER BY i.number LIMIT 1`);
    const label = `INV-${String(invoice.number).padStart(6, "0")}`;
    await loginAndLand(page, "frontdesk1@irontemple.example", /\/dashboard/);
    await page.goto("/g/iron-temple/payments?view=invoices&status=overdue");
    await page.getByRole("link", { name: label }).click();
    await expect(page).toHaveURL(new RegExp(`/invoices/${invoice.id}`));
    await expect(page.locator("main header").getByText("Overdue", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Record payment" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Method").selectOption("TRANSFER");
    await dialog.getByRole("button", { name: "Record payment" }).click();
    await expect(dialog.getByText("Add the transfer / UPI reference")).toBeVisible();
    await dialog.getByLabel(/Reference/).fill("UTR998877");
    await dialog.getByRole("button", { name: "Record payment" }).click();
    await expect(page.getByText(/invoice paid in full/)).toBeVisible();
    await expect(page.locator("main header").getByText("Paid", { exact: true })).toBeVisible();
    await expect(page.getByText("UTR998877")).toBeVisible();

    await page.goto("/g/iron-temple/payments?view=invoices&status=overdue");
    await expect(page.getByRole("link", { name: label })).toHaveCount(0);
    // Front desk cannot refund.
    await page.goto(`/g/iron-temple/invoices/${invoice.id}`);
    await expect(page.getByRole("button", { name: "Refund" })).toHaveCount(0);
  });

  test("a manager refunds part of a payment; the invoice shows it and the totals update", async ({ page }) => {
    const pay = await one(`SELECT p."invoiceId" AS "invoiceId", p."amountMinor" AS amount FROM $S."Payment" p JOIN $S."Gym" g ON g.id = p."gymId"
                           WHERE g.slug = 'iron-temple' AND p.status = 'COMPLETED' AND p."invoiceId" IS NOT NULL
                             AND (SELECT count(*) FROM $S."Payment" x WHERE x."invoiceId" = p."invoiceId") = 1
                           ORDER BY p."receivedAt" DESC LIMIT 1`);
    await loginAndLand(page, "manager1@irontemple.example", /\/dashboard/);
    await page.goto(`/g/iron-temple/invoices/${pay.invoiceId}`);
    await page.getByRole("button", { name: "Refund" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(/Amount/).fill(String(Number(pay.amount) / 100 + 1)); // more than paid
    await dialog.getByLabel("Reason").fill("Facility closed two days");
    await dialog.getByRole("button", { name: "Record refund" }).click();
    await expect(page.getByText(/cannot be more than the amount still refundable/)).toBeVisible();

    await dialog.getByLabel(/Amount/).fill("500");
    await dialog.getByRole("button", { name: "Record refund" }).click();
    await expect(page.getByText("Refund recorded.")).toBeVisible();
    await expect(page.getByText(/Refunded ₹500\.00 on .* — Facility closed two days/)).toBeVisible();
    const status = await one(`SELECT status FROM $S."Payment" WHERE "invoiceId" = '${pay.invoiceId}'`);
    expect(status.status).toBe("PARTIALLY_REFUNDED");
  });

  test("a new member is sold a membership with part payment, leaving a balance", async ({ page }) => {
    const s = Date.now().toString(36).slice(-6);
    await loginAndLand(page, "frontdesk1@irontemple.example", /\/dashboard/);
    await page.goto("/g/iron-temple/members/new");
    await page.getByLabel("First name").fill("Pay");
    await page.getByLabel("Last name").fill(`Later${s}`);
    await page.getByRole("button", { name: "Add member" }).click();
    await expect(page.getByRole("heading", { name: `Pay Later${s}` })).toBeVisible({ timeout: 20_000 });

    await page.getByRole("link", { name: "Sell membership" }).click();
    const monthly = await page.locator("#planId option", { hasText: "Monthly Standard" }).first().getAttribute("value");
    await page.getByLabel("Plan").selectOption(monthly!);
    await page.getByLabel("Part payment now").check();
    await page.getByLabel(/Amount received/).fill("1000");
    await page.getByRole("button", { name: "Sell membership" }).click();
    await expect(page).toHaveURL(/\/invoices\//, { timeout: 20_000 });
    await expect(page.locator("main header").getByText("Open", { exact: true })).toBeVisible();
    await expect(page.getByRole("row", { name: /Balance due/ })).toBeVisible();
    await expect(page.getByText("₹1,000.00 · Cash")).toBeVisible();
  });

  test("the payments list shows totals for the period", async ({ page }) => {
    await loginAndLand(page, "owner@irontemple.example", /\/dashboard/);
    await page.getByRole("link", { name: "Payments" }).click();
    for (const label of ["Received", "Refunded", "Net", "By method"]) await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
    await expect(page.locator("table tbody tr").first()).toBeVisible();
  });
});
