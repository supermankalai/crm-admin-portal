/**
 * GymPilot Studio: load converted clips (from studio:convert) into storage and the catalogue.
 * Runs on the server as the fitcrm user, with the owner role (MIGRATION_DATABASE_URL):
 *
 *   npm run studio:import -- /tmp/studio-out
 *
 * Copies videos/ and thumbs/ into STORAGE_DIR/studio/, then upserts the catalogue. Clips no longer
 * in the manifest are hidden, not deleted. Free clips: scripts/studio-free-clips.json
 * ({ "MEN/CHEST": "Barbell Bench Press" }); otherwise the first clip by name. See docs/STUDIO.md.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

async function main() {
  const dir = process.argv[2];
  if (!dir) throw new Error("Usage: npm run studio:import -- <converted folder>");
  const { getEnv } = await import("@/server/env");
  const { createPrismaClient } = await import("@/server/db/create-client");
  const { importStudioCatalog } = await import("@/server/services/studio/catalog");
  const env = getEnv();
  if (!env.MIGRATION_DATABASE_URL) throw new Error("MIGRATION_DATABASE_URL is required");

  const entries = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
  const overrides = JSON.parse(readFileSync(path.join(process.cwd(), "scripts", "studio-free-clips.json"), "utf8"));
  const storage = path.resolve(env.STORAGE_DIR, "studio");
  let copied = 0;
  for (const kind of ["videos", "thumbs"]) {
    mkdirSync(path.join(storage, kind), { recursive: true });
    for (const f of readdirSync(path.join(dir, kind))) {
      const target = path.join(storage, kind, f);
      if (!existsSync(target)) {
        copyFileSync(path.join(dir, kind, f), target);
        copied++;
      }
    }
  }
  const db = createPrismaClient(env.MIGRATION_DATABASE_URL, env.DATABASE_SCHEMA, 1);
  try {
    const r = await importStudioCatalog(db, entries, overrides);
    console.log(`✔ ${copied} files copied; catalogue: ${r.created} new, ${r.updated} updated, ${r.hidden} hidden`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
