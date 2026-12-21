import { expect, test } from "@playwright/test";
import { testDb } from "./db";
import { loginAndLand } from "./helpers";

/**
 * Marketing part 3 (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md): a gym connected
 * to WhatsApp sees its number, the four messages and usage, and each member's messages. Talking to
 * Meta is covered by the integration tests with a fake API; here the connection is arranged in the
 * database (without a token, which nothing on these screens needs).
 */

const OWNER = "owner@irontemple.example";
const DESK = "frontdesk1@irontemple.example";
let memberId = "";
let memberName = "";

test.beforeAll(async () => {
  await testDb(async (db, schema) => {
    await db.query(`SET search_path = "${schema}"`);
    const { rows: gyms } = await db.query<{ id: string; owner: string }>(
      `SELECT g.id, s.id AS owner FROM "Gym" g JOIN "StaffMember" s ON s."gymId" = g.id AND s.role = 'OWNER' WHERE g.slug = 'iron-temple' LIMIT 1`
    );
    const gym = gyms[0];
    await db.query(
      `INSERT INTO "WhatsAppConnection" (id, "gymId", status, "wabaId", "phoneNumberId", "displayPhone", "verifiedName", quality, currency, "connectedById", "updatedAt")
       VALUES ('e2e-wa-conn', $1, 'CONNECTED', '5550001', '5550002', '+91 98765 00000', 'Iron Temple Fitness', 'GREEN', 'INR', $2, now())
       ON CONFLICT ("gymId") DO UPDATE SET status = 'CONNECTED', "displayPhone" = EXCLUDED."displayPhone"`,
      [gym.id, gym.owner]
    );
    for (const kind of ["WELCOME", "EXPIRING", "EXPIRED", "PAYMENT"]) {
      await db.query(
        `INSERT INTO "WhatsAppTemplate" ("gymId", kind, enabled, "liveName", "liveBody", "liveVersion", "updatedAt")
         VALUES ($1, $2::"WaKind", true, $3, 'Hi {name}, this is {gym}.', 1, now())
         ON CONFLICT ("gymId", kind) DO UPDATE SET enabled = true`,
        [gym.id, kind, `gp_${kind.toLowerCase()}_1`]
      );
    }
    const { rows: members } = await db.query<{ id: string; firstName: string; lastName: string }>(
      `SELECT id, "firstName", "lastName" FROM "Member" WHERE "gymId" = $1 AND "deletedAt" IS NULL AND prospect = false ORDER BY "memberNumber" LIMIT 1`,
      [gym.id]
    );
    memberId = members[0].id;
    memberName = `${members[0].firstName} ${members[0].lastName}`;
    await db.query(`UPDATE "Member" SET "whatsappOptIn" = true WHERE id = $1`, [memberId]);
    // Details stay unreadable here (no app key in the test runner): the page still lists them.
    await db.query(
      `INSERT INTO "WhatsAppMessage" (id, "gymId", "memberId", kind, "dedupeKey", "paramsEnc", status, "notAfter", "sentAt", "errorCode", "updatedAt")
       VALUES ('e2e-wa-1', $1, $2, 'WELCOME', 'e2e:welcome', 'x', 'READ', now() + interval '1 day', now() - interval '1 hour', NULL, now()),
              ('e2e-wa-2', $1, $2, 'PAYMENT', 'e2e:payment', 'x', 'FAILED', now() + interval '1 day', NULL, 131026, now())
       ON CONFLICT DO NOTHING`,
      [gym.id, memberId]
    );
  });
});

test.describe("marketing: WhatsApp", () => {
  test("owner sees the number, the four messages and usage, and switches one off and on", async ({ page }) => {
    test.setTimeout(240_000); // the dev server compiles each page on first visit
    await loginAndLand(page, OWNER, /\/dashboard/);

    await page.goto("/g/iron-temple/marketing/whatsapp");
    await expect(page.getByRole("heading", { name: "WhatsApp", level: 1 })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("+91 98765 00000")).toBeVisible();
    for (const label of ["Welcome", "Membership expiring", "Membership expired", "Payment received"]) {
      await expect(page.getByRole("heading", { name: label, level: 3 })).toBeVisible();
    }
    await expect(page.getByText(/Meta's approximate figures/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Disconnect" })).toBeVisible();

    const toggle = page.getByRole("checkbox", { name: 'Send "Membership expiring"' });
    await expect(toggle).toBeChecked();
    // An unsaved, unfinished edit in the wording box never stops the switch.
    await page.getByRole("region", { name: "Membership expiring" }).getByRole("textbox").first().fill("");
    await toggle.uncheck();
    await expect(page.getByText("Saved.")).toBeVisible({ timeout: 30_000 });
    await expect(toggle).not.toBeChecked({ timeout: 30_000 });
    await expect(toggle).toBeEnabled({ timeout: 30_000 });
    await toggle.check();
    await expect(page.getByText("Switched on.")).toBeVisible({ timeout: 30_000 });
    await expect(toggle).toBeChecked();

    await page.goto(`/g/iron-temple/members/${memberId}`);
    await expect(page.getByRole("heading", { name: memberName, level: 1 })).toBeVisible({ timeout: 60_000 });
    const card = page.getByRole("region", { name: "WhatsApp updates" });
    await expect(card).toBeVisible();
    await expect(card.getByText("Read", { exact: true }).first()).toBeVisible();
    await expect(card.getByText("Failed", { exact: true }).first()).toBeVisible();
    await expect(card.getByText("The number isn't on WhatsApp, or can't receive messages right now.").first()).toBeVisible();
  });

  test("front desk sees the tab without the controls", async ({ page }) => {
    test.setTimeout(240_000);
    await loginAndLand(page, DESK, /\/(dashboard|members|check-in)/);
    await page.goto("/g/iron-temple/marketing/whatsapp");
    await expect(page.getByRole("heading", { name: "WhatsApp", level: 1 })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("+91 98765 00000")).toBeVisible();
    await expect(page.getByRole("button", { name: "Disconnect" })).toHaveCount(0);
  });

  test("the webhook refuses unsigned posts", async ({ request }) => {
    const hook = await request.post("/api/whatsapp/webhook", { data: { object: "whatsapp_business_account", entry: [] } });
    expect([401, 503]).toContain(hook.status());
  });
});
