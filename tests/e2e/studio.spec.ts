import { expect, test } from "@playwright/test";
import { testDb } from "./db";
import { loginAndLand } from "./helpers";

/** GymPilot Studio, owner side (docs/STUDIO.md). Iron Temple is on Pro (Studio included); Pulse Fitness is on Starter. */

type Row = Record<string, string>;
const rows = (sql: string) => testDb(async (db, schema) => (await db.query(sql.replaceAll("$S", `"${schema}"`))).rows as Row[]);

test.describe("studio", () => {
  test("owner switches Studio on, sees the long plans ticked, and unticks one", async ({ page }) => {
    test.setTimeout(240_000); // the dev server compiles each page on first visit
    await loginAndLand(page, "owner@irontemple.example", /\/dashboard/);
    await page.getByRole("link", { name: "Studio", exact: true }).click();
    await expect(page.getByRole("heading", { name: "GymPilot Studio" })).toBeVisible({ timeout: 30_000 });

    const toggle = page.getByRole("switch", { name: "Show Studio to members" });
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(page.getByText("Studio is on for your members.")).toBeVisible({ timeout: 20_000 });
    await expect(toggle).toBeChecked({ timeout: 20_000 });

    const long = await rows(`SELECT p.name FROM $S."MembershipPlan" p JOIN $S."Gym" g ON g.id = p."gymId"
                             WHERE g.slug = 'iron-temple' AND p."isActive" AND p."deletedAt" IS NULL AND p.type <> 'TRIAL' AND p."durationDays" >= 180 ORDER BY p.name`);
    expect(long.length).toBeGreaterThan(0);
    const tick = (name: string) => page.getByRole("checkbox", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · `) });
    for (const p of long) await expect(tick(p.name)).toBeChecked({ timeout: 20_000 });

    await tick(long[0].name).click();
    await expect(tick(long[0].name)).not.toBeChecked({ timeout: 20_000 });
    await page.reload();
    await expect(tick(long[0].name)).not.toBeChecked({ timeout: 30_000 });
  });

  test("a Starter gym's owner has no Studio in the menu", async ({ page }) => {
    test.setTimeout(120_000);
    await loginAndLand(page, "owner@pulsefitness.example", /\/g\/pulse-fitness\/dashboard/);
    await expect(page.getByRole("link", { name: "Membership plans" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("link", { name: "Studio", exact: true })).toHaveCount(0);
  });
});
