/**
 * First-time setup of a new (production) database, after `npm run db:migrate`. Never deletes or
 * changes anything that exists, so it's safe to run again:
 *
 *   npm run platform:bootstrap -- --email you@example.com --name "Your Name"
 *
 * - Adds the platform plans (Starter, Growth, Pro, as in prisma/seed/config.ts) if there are no
 *   plans yet. Edit prices, limits and features afterwards in Admin → Plans.
 * - Creates the platform administrator with that email if nobody has it yet. The password is
 *   asked for (hidden), or read from ADMIN_PASSWORD for unattended runs.
 *
 * Gyms are not created here: they sign up at /signup and the administrator approves them.
 * Runs as the owner role (MIGRATION_DATABASE_URL), like the other operational scripts.
 */
import { createInterface } from "node:readline";
import { createId } from "@paralleldrive/cuid2";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

/** Ask for a password without echoing it. */
function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const write = (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput.bind(rl);
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
      if (s.startsWith(question)) write(s);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

async function main() {
  const email = arg("email")?.trim().toLowerCase();
  const name = arg("name")?.trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name) {
    console.error('Usage: npm run platform:bootstrap -- --email you@example.com --name "Your Name"');
    process.exit(1);
  }

  const { getEnv } = await import("@/server/env");
  const { createPrismaClient } = await import("@/server/db/create-client");
  const { hashPassword } = await import("@/server/auth/password");
  const { PLATFORM_PLANS } = await import("../prisma/seed/config");
  const { newPasswordSchema } = await import("@/lib/validation/auth");
  const env = getEnv();
  if (!env.MIGRATION_DATABASE_URL) throw new Error("MIGRATION_DATABASE_URL is required");
  const db = createPrismaClient(env.MIGRATION_DATABASE_URL, env.DATABASE_SCHEMA, 1);

  try {
    if ((await db.platformPlan.count()) === 0) {
      await db.platformPlan.createMany({ data: PLATFORM_PLANS.map((p) => ({ id: createId(), ...p })) });
      console.log(`✔ Added ${PLATFORM_PLANS.length} platform plans (${PLATFORM_PLANS.map((p) => p.name).join(", ")})`);
    } else {
      console.log("• Platform plans already exist; left as they are");
    }

    const existing = await db.user.findUnique({ where: { email }, select: { isSuperAdmin: true } });
    if (existing) {
      console.log(existing.isSuperAdmin ? `• ${email} is already a platform administrator` : `✖ ${email} already exists as a normal user; choose another email for the administrator`);
      if (!existing.isSuperAdmin) process.exitCode = 1;
      return;
    }

    const password = process.env.ADMIN_PASSWORD ?? (await askHidden("Password for the administrator: "));
    const policy = newPasswordSchema.safeParse(password);
    if (!policy.success) {
      console.error(`✖ ${policy.error.issues[0]?.message ?? "Choose a stronger password"}.`);
      process.exitCode = 1;
      return;
    }
    if (!process.env.ADMIN_PASSWORD && (await askHidden("Type it again: ")) !== password) {
      console.error("✖ The passwords don't match.");
      process.exitCode = 1;
      return;
    }
    await db.user.create({ data: { id: createId(), email, name, passwordHash: await hashPassword(password), isSuperAdmin: true } });
    console.log(`✔ Platform administrator ${email} created. Sign in at ${env.APP_URL}/login`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("✖ bootstrap failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
