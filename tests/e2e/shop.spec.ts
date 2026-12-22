import { expect, test } from "@playwright/test";
import { testDb } from "./db";
import { loginAndLand } from "./helpers";

/**
 * Gym shop (docs/SHOP.md): the owner adds a product and marks it out of stock, then handles a
 * member's order at the desk: Mark ready → Collected (UPI), which records the member's payment.
 * Members place orders in the app (covered by the integration and mobile tests).
 */

const OWNER = "owner@irontemple.example";

test.describe("gym shop", () => {
  test("products, then an order from placed to collected", async ({ page }) => {
    test.setTimeout(240_000); // the dev server compiles each page on first visit
    const s = Date.now().toString(36).slice(-5);
    const name = `Whey Protein ${s}`;

    await loginAndLand(page, OWNER, /\/dashboard/);
    await page.getByRole("link", { name: "Shop", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Shop", level: 1 })).toBeVisible({ timeout: 30_000 });

    // Products: add one with flavours, then mark it out of stock.
    await page.getByRole("link", { name: "Products" }).click();
    await page.getByRole("button", { name: "Add product" }).click();
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("Category").selectOption({ label: "Supplements" });
    await page.getByLabel(/^Price/).fill("2499.00");
    await page.getByLabel(/^Options/).fill("Chocolate, Vanilla");
    await page.getByRole("button", { name: "Save product" }).click();
    await expect(page.getByText(`${name} saved.`)).toBeVisible({ timeout: 20_000 });
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row.getByText("₹2,499.00")).toBeVisible();
    await expect(row.getByText("Chocolate, Vanilla")).toBeVisible();
    const inStock = row.getByRole("switch", { name: `In stock: ${name}` });
    await expect(inStock).toBeChecked();
    await inStock.click();
    await expect(inStock).not.toBeChecked({ timeout: 20_000 });
    await expect(inStock).toBeEnabled({ timeout: 20_000 }); // saved
    await page.reload();
    await expect(page.getByRole("row").filter({ hasText: name }).getByRole("switch", { name: `In stock: ${name}` })).not.toBeChecked();

    // A member's order arrives (placed in the app).
    const { memberId, number } = await testDb(async (db, schema) => {
      const q = (sql: string, params: unknown[] = []) => db.query(sql.replaceAll("$S", `"${schema}"`), params);
      const gym = (await q(`SELECT id FROM $S."Gym" WHERE slug = 'iron-temple'`)).rows[0];
      const member = (await q(`SELECT id FROM $S."Member" WHERE "gymId" = $1 AND "deletedAt" IS NULL AND NOT prospect ORDER BY "memberNumber" LIMIT 1`, [gym.id])).rows[0];
      const product = (await q(`SELECT id, name, "priceMinor" FROM $S."ShopProduct" WHERE "gymId" = $1 AND name = $2`, [gym.id, name])).rows[0];
      const n = (await q(`SELECT coalesce(max(number), 1000) + 1 AS n FROM $S."ShopOrder" WHERE "gymId" = $1`, [gym.id])).rows[0].n as number;
      const orderId = `e2e${s}order`;
      await q(`INSERT INTO $S."ShopOrder" (id, "gymId", number, "memberId", "totalMinor", currency, note, "updatedAt") VALUES ($1, $2, $3, $4, $5, 'INR', 'Chocolate please', now())`, [orderId, gym.id, n, member.id, product.priceMinor]);
      await q(`INSERT INTO $S."ShopOrderItem" (id, "gymId", "orderId", "productId", name, option, "unitPriceMinor", quantity, "lineTotalMinor") VALUES ($1, $2, $3, $4, $5, 'Chocolate', $6, 1, $6)`, [`e2e${s}item`, gym.id, orderId, product.id, product.name, product.priceMinor]);
      return { memberId: member.id as string, number: n };
    });

    // Orders: find it, mark ready, then collected with UPI.
    await page.goto(`/g/iron-temple/shop/orders?q=${number}`);
    const order = page.getByRole("article", { name: `Order #${number}` });
    await expect(order).toBeVisible({ timeout: 30_000 });
    await expect(order.getByText("Order placed")).toBeVisible();
    await expect(order.getByText("Chocolate please")).toBeVisible();
    await order.getByRole("button", { name: "Mark ready" }).click();
    await expect(order.getByText("Ready to collect")).toBeVisible({ timeout: 20_000 });
    await order.getByRole("button", { name: "Collected" }).click();
    await page.getByRole("radio", { name: "UPI / bank transfer" }).check();
    await page.getByLabel(/^Reference/).fill(`UPI${s}`);
    await page.getByRole("button", { name: "Mark collected" }).click();
    await expect(order.getByText("Collected", { exact: true })).toBeVisible({ timeout: 20_000 });

    // The sale is a normal payment on the member.
    await page.goto(`/g/iron-temple/members/${memberId}?tab=payments`);
    const payment = page.getByRole("row").filter({ hasText: `UPI${s}` });
    await expect(payment).toBeVisible({ timeout: 30_000 });
    await expect(payment.getByText("₹2,499.00")).toBeVisible();
  });
});
