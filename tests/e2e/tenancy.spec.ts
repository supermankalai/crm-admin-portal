import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { login, loginAndLand } from "./helpers";

test.describe("tenant isolation through pages and API routes", () => {
  test("a gym owner cannot open another gym's pages (404, not 403)", async ({ page }) => {
    await loginAndLand(page, "owner@pulsefitness.example", /\/g\/pulse-fitness\/dashboard/);
    const response = await page.goto("/g/iron-temple/dashboard");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(page.getByText("Iron Temple Fitness")).toHaveCount(0);
  });

  test("the context API answers only for the caller's own gym", async ({ page }) => {
    const anonymous = await page.request.get("/api/g/pulse-fitness/context");
    expect(anonymous.status()).toBe(401);

    await loginAndLand(page, "owner@pulsefitness.example", /\/g\/pulse-fitness\/dashboard/);
    const own = await page.request.get("/api/g/pulse-fitness/context");
    expect(own.status()).toBe(200);
    const body = await own.json();
    expect(body).toMatchObject({ role: "OWNER", gym: { slug: "pulse-fitness" }, plan: { code: "STARTER" } });
    expect(body.permissions).toContain("settings.manage");

    const other = await page.request.get("/api/g/iron-temple/context");
    expect(other.status()).toBe(404);
    const unknown = await page.request.get("/api/g/does-not-exist/context");
    expect(unknown.status()).toBe(404);
  });

  test("a super admin cannot casually open a gym", async ({ page }) => {
    await login(page, "superadmin@fitcrm.example", "SuperAdmin#2026");
    await expect(page).toHaveURL(/\/admin$/, { timeout: 20_000 });
    const response = await page.goto("/g/iron-temple/dashboard");
    expect(response?.status()).toBe(404);
  });
});

test.describe("roles", () => {
  test("a trainer sees a trainer's access, a front-desk user sees theirs", async ({ page }) => {
    await loginAndLand(page, "trainer1@irontemple.example", /\/g\/iron-temple\/dashboard/);
    await expect(page.getByText("My clients", { exact: true })).toBeVisible();
    await expect(page.getByText("My upcoming classes")).toBeVisible();
    await expect(page.getByText("Revenue today")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Plan & billing" })).toHaveCount(0);

    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Log out" }).click();

    await loginAndLand(page, "frontdesk1@irontemple.example", /\/g\/iron-temple\/dashboard/);
    await expect(page.getByText("Active members", { exact: true })).toBeVisible();
    await expect(page.getByText("Revenue today")).toHaveCount(0); // no financials for front desk
    await expect(page.getByRole("link", { name: "Membership plans" })).toBeVisible();
  });
});

test.describe("gym switching", () => {
  test("a user in two gyms switches between them with a different role in each", async ({ page }) => {
    await loginAndLand(page, "priya.nair@fitcrm.example", /\/select-gym/);
    await page.getByRole("link", { name: /Iron Temple Fitness/ }).click();
    await expect(page).toHaveURL(/\/g\/iron-temple\/dashboard/);
    await expect(page.getByText(/Iron Temple Fitness · .* · Trainer$/)).toBeVisible();
    await expect(page.getByText("Revenue today")).toHaveCount(0);

    await page.getByRole("button", { name: /Current gym: Iron Temple Fitness/ }).first().click();
    await page.getByRole("menuitem", { name: /Zen Strength Collective/ }).click();
    await expect(page).toHaveURL(/\/g\/zen-strength\/dashboard/);
    await expect(page.getByText(/Zen Strength Collective · .* · Manager$/)).toBeVisible();
    await expect(page.getByText("Revenue today")).toBeVisible(); // managers see financials
    // Zen Strength is on a trial: the countdown banner is shown.
    await expect(page.getByRole("status").filter({ hasText: "Free trial" })).toBeVisible();
  });
});

test.describe("gym sign-up", () => {
  /** The newest link of this kind emailed to `to` (the test server writes emails to .dev-outbox). */
  async function emailedLink(to: string, kind: "confirm" | "complete") {
    for (let i = 0; i < 20; i++) {
      const files = (await readdir(".dev-outbox").catch(() => [] as string[])).filter((f) => f.includes(to) && f.endsWith(".eml")).sort();
      for (const f of files.reverse()) {
        const match = (await readFile(path.join(".dev-outbox", f), "utf8")).match(new RegExp(`https?://\\S+/signup/${kind}/[A-Za-z0-9_-]+`));
        if (match) return new URL(match[0]).pathname;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`No ${kind} link emailed to ${to}`);
  }

  test("request → confirm email → admin approves → set up from the emailed link", async ({ page, browser }) => {
    const stamp = Date.now().toString(36);
    const gymName = `Peak Performance ${stamp}`;
    const email = `meera.${stamp}@peak.example`;
    await page.goto("/signup");
    await page.getByLabel("Gym name").fill(gymName);
    await expect(page.getByLabel("Your gym's address")).toHaveValue(`peak-performance-${stamp}`);
    await page.getByLabel("City").fill("Pune");
    await page.getByLabel("Members (roughly)").selectOption("300-1000");
    await page.getByLabel("Branches").fill("2");
    await page.getByRole("button", { name: "Continue" }).click();

    await page.getByLabel("Your full name").fill("Meera Kapoor");
    await page.getByLabel("Work email").fill(email);
    await page.getByLabel("Mobile number").fill("+91 98200 11223");
    await page.getByRole("button", { name: "Continue" }).click();

    await page.getByText("Pro", { exact: true }).click();
    await page.getByLabel("How did you hear about us?").selectOption("A friend or colleague");
    await page.getByLabel(/Anything we should know/).fill("About 400 members, two branches.");
    await page.getByRole("button", { name: "Send request" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Check your inbox" })).toContainText(email);

    // The requester confirms their email from the message they got.
    await page.goto(await emailedLink(email, "confirm"));
    await page.getByRole("button", { name: "Confirm my email" }).click();
    await expect(page.getByText("Thanks, your email is confirmed.")).toBeVisible();

    // The platform admin sees every detail and approves.
    const adminContext = await browser.newContext();
    const admin = await adminContext.newPage();
    await login(admin, "superadmin@fitcrm.example", "SuperAdmin#2026");
    await expect(admin).toHaveURL(/\/admin/, { timeout: 20_000 });
    await admin.getByRole("link", { name: /Trial requests/ }).click();
    await admin.getByRole("link", { name: gymName }).click();
    await expect(admin.getByRole("heading", { name: gymName, level: 1 })).toBeVisible();
    for (const text of ["Meera Kapoor", email, "+91 98200 11223", "Pune", "300-1000", "A friend or colleague", "About 400 members, two branches.", "Email confirmed"]) {
      await expect(admin.getByText(text, { exact: true }).first()).toBeVisible();
    }
    await admin.getByLabel("Private notes").fill("Called; wants to start next week.");
    await admin.getByRole("button", { name: "Save notes" }).click();
    await expect(admin.getByText("Note saved.")).toBeVisible();
    await admin.getByRole("button", { name: `Approve ${gymName}` }).click();
    await expect(admin.getByText(`Emailed to ${email}.`)).toBeVisible();
    await adminContext.close();

    // The requester follows the emailed link, chooses a password and lands in their trial.
    const link = await emailedLink(email, "complete");
    await page.goto(link);
    await expect(page.getByRole("heading", { name: `Set up ${gymName}` })).toBeVisible();
    await page.getByLabel("Password", { exact: true }).fill("Peak-Perform1");
    await page.getByLabel("Confirm password").fill("Peak-Perform1");
    await page.getByRole("button", { name: `Create ${gymName} and start the trial` }).click();

    await expect(page).toHaveURL(new RegExp(`/g/peak-performance-${stamp}/dashboard`), { timeout: 30_000 });
    await expect(page.getByText(new RegExp(`${gymName} · .* · Owner$`))).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Free trial" })).toContainText("14 days left");
    await page.getByRole("link", { name: "Plan & billing" }).click();
    await expect(page.getByText("Pro plan")).toBeVisible();

    // The link worked once.
    await page.goto(link);
    await expect(page.getByText(/isn.t valid any more/)).toBeVisible();
  });

  test("a taken address is reported on the gym step", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("Gym name").fill("Another Iron Temple");
    await page.getByLabel("Your gym's address").fill("iron-temple");
    await page.getByLabel("City").fill("Chennai");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Your full name").fill("Copy Cat");
    await page.getByLabel("Work email").fill(`copy.${Date.now().toString(36)}@cat.example`);
    await page.getByLabel("Mobile number").fill("+91 98200 44556");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Send request" }).click();

    await expect(page.getByText("This address is already taken. Try another.").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel("Gym name")).toBeVisible(); // back on step 1
  });

  test("reserved addresses are rejected before submitting", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("Gym name").fill("Admin");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("This address is reserved")).toBeVisible();
  });
});
