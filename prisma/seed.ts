/**
 * Seed: `npx prisma db seed` (or `npm run db:reset`).
 *
 * Runs as the OWNER role (MIGRATION_DATABASE_URL). Safe to run repeatedly: all tables in the
 * schema are truncated first, then fresh data is inserted using a fixed faker seed.
 * Personal data goes through the same encryption module as the app (src/server/crypto).
 */
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

async function main() {
  // Imported after the env is loaded: these modules validate configuration on first use.
  const { getEnv } = await import("@/server/env");
  const { createPrismaClient } = await import("@/server/db/create-client");
  const { hashPassword } = await import("@/server/auth/password");
  const { GYMS, MEMBER_APP, PASSWORDS, PLATFORM_PLANS, SHARED_USER, SUPER_ADMIN } = await import("./seed/config");
  const { at, id, int, past } = await import("./seed/lib");
  const { seedGym } = await import("./seed/gym");
  const { seedMemberApp } = await import("./seed/member-app");
  const { removeSeededPhotoFiles, seedFitness } = await import("./seed/fitness");
  const { seedDiet } = await import("./seed/diet");
  const { seedExpenses } = await import("./seed/expenses");
  const { seedEngagement } = await import("./seed/engagement");
  const { seedMaestroFixtures } = await import("./seed/maestro");
  const { seedDevices } = await import("./seed/devices");
  const { seedMarketing } = await import("./seed/marketing");
  const { seedMeta } = await import("./seed/meta");
  const { seedWhatsApp } = await import("./seed/whatsapp");
  const { seedShop } = await import("./seed/shop");
  const { seedBanners } = await import("./seed/banners");
  const { seedOnlinePay } = await import("./seed/online-pay");

  const env = getEnv();
  if (!env.MIGRATION_DATABASE_URL) throw new Error("MIGRATION_DATABASE_URL is required to seed");
  if (env.NODE_ENV === "production") throw new Error("Refusing to seed a production database");

  const db = createPrismaClient(env.MIGRATION_DATABASE_URL, env.DATABASE_SCHEMA, 4);
  const started = Date.now();
  try {
    console.log("Clearing existing data…");
    await removeSeededPhotoFiles(db);
    const tables = await db.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = ${env.DATABASE_SCHEMA} AND tablename <> '_prisma_migrations'`;
    if (tables.length) {
      const list = tables.map((t) => `"${env.DATABASE_SCHEMA}"."${t.tablename}"`).join(", ");
      // TRUNCATE is not blocked by the append-only row triggers (it is an owner-only operation).
      await db.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
    }

    console.log("Platform…");
    const plans = PLATFORM_PLANS.map((p) => ({ ...p, id: id(), currency: "INR" }));
    await db.platformPlan.createMany({ data: plans });
    const planIds = Object.fromEntries(plans.map((p) => [p.code, p.id]));

    const [superAdminHash, staffPasswordHash] = await Promise.all([
      hashPassword(PASSWORDS.superAdmin),
      hashPassword(PASSWORDS.staff),
    ]);
    const superAdminId = id();
    const sharedUserId = id();
    await db.user.createMany({
      data: [
        { id: superAdminId, email: SUPER_ADMIN.email, name: SUPER_ADMIN.name, passwordHash: superAdminHash, isSuperAdmin: true, createdAt: at(-450, 9) },
        { id: sharedUserId, email: SHARED_USER.email, name: SHARED_USER.name, passwordHash: staffPasswordHash, createdAt: at(-400, 9), lastLoginAt: past(at(-1, 8)) },
      ],
    });
    await db.platformAuditLog.createMany({
      data: Array.from({ length: 6 }, () => ({ actorUserId: superAdminId, action: "auth.login", ip: "10.0.0.5", createdAt: past(at(-int(0, 20), int(9, 18))) })),
    });

    console.log("Gyms…");
    for (const spec of GYMS) {
      await seedGym(db, spec, { planIds, staffPasswordHash, sharedUserId, superAdminId });
      await db.platformAuditLog.createMany({
        data: [{ action: "gym.signup", targetType: "Gym", targetId: spec.slug, metadata: { plan: spec.planCode }, createdAt: at(-spec.createdDaysAgo, 9) }],
      });
    }

    // Free trial requests for the platform console: two confirmed and waiting for review, one turned down.
    await db.trialRequest.createMany({
      data: [
        { gymName: "Flex Factory", slug: "flex-factory", timezone: "Asia/Kolkata", currency: "INR", planId: planIds.GROWTH, contactName: "Rohan Mehta", email: "rohan@flexfactory.example", phone: "+91 98200 11223", city: "Pune", membersRange: "300-1000", locations: 2, heardFrom: "Google search", message: "Two branches in Pune, about 300 members.", confirmedAt: at(-1, 10), createdAt: at(-1, 10) },
        { gymName: "Lotus Yoga Studio", slug: "lotus-yoga", timezone: "Asia/Kolkata", currency: "INR", planId: planIds.STARTER, contactName: "Ananya Rao", email: "ananya@lotusyoga.example", phone: "+91 99001 22334", city: "Bengaluru", membersRange: "Under 100", locations: 1, heardFrom: "A friend or colleague", confirmedAt: at(0, 9), createdAt: at(0, 9) },
        { gymName: "Test Gym Please Ignore", slug: "test-gym-ignore", timezone: "Asia/Kolkata", currency: "INR", planId: planIds.STARTER, contactName: "Spam Bot", email: "bot@spam.example", phone: "+91 90000 00000", city: "Nowhere", membersRange: "Under 100", locations: 1, confirmedAt: at(-4, 3), status: "REJECTED", decisionNote: "Duplicate test request.", reviewedById: superAdminId, reviewedAt: at(-3, 12), createdAt: at(-4, 3) },
      ],
    });

    console.log("Member app accounts…");
    await seedMemberApp(db, { memberPasswordHash: await hashPassword(PASSWORDS.member) });

    console.log("Workouts, progress and PT sessions…");
    await seedFitness(db);

    console.log("Diet plans…");
    await seedDiet(db);

    console.log("Expenses and bills…");
    await seedExpenses(db);

    console.log("Announcements, notifications and preferences…");
    await seedEngagement(db);

    console.log("Attendance devices…");
    await seedDevices(db);

    console.log("Leads…");
    await seedMarketing(db);

    console.log("Meta lead ads…");
    await seedMeta(db);

    console.log("WhatsApp messages…");
    await seedWhatsApp(db);

    console.log("Gym shop…");
    await seedShop(db);
    await seedBanners(db);

    console.log("Online plan payments…");
    await seedOnlinePay(db);

    console.log("Fixtures for the Maestro end-to-end tests…");
    await seedMaestroFixtures(db);

    console.log(`\n✔ Seed complete in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    console.log(`  Super admin: ${SUPER_ADMIN.email} / ${PASSWORDS.superAdmin}`);
    console.log(`  All gym staff (see README for the full list): password ${PASSWORDS.staff}`);
    console.log(`  Multi-gym user: ${SHARED_USER.email} (Trainer @ iron-temple, Manager @ zen-strength)`);
    console.log(`  Member app: member1…member${MEMBER_APP.accountsPerGym}@<gym domain>, ${MEMBER_APP.shared.email} (two gyms), ${MEMBER_APP.phoneOnly.phone} (phone only): password ${PASSWORDS.member}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("✖ Seed failed:", error instanceof Error ? error.message.trim() || error.name : error);
  if (error instanceof Error && "meta" in error) console.error((error as { meta?: unknown }).meta);
  process.exit(1);
});
