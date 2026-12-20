import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { withAnonymous } from "@/server/db/context";
import { getEnv } from "@/server/env";
import { AppError, UnauthenticatedError } from "@/server/errors";
import { metaConfig } from "@/server/meta/config";
import { metaKey } from "@/server/meta/keys";
import { parseSignedRequest } from "@/server/meta/signature";

/**
 * Meta's data-deletion callback (docs/MARKETING_META.md D10). GymPilot keeps no Facebook profile data
 * (lead-ad leads belong to the gym that ran the ad), so a request is recorded, by a keyed hash of
 * the app-scoped user id, and answered with a status link.
 */

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const CODE = /^[A-Z2-7]{12}$/;

function newCode(): string {
  return [...randomBytes(12)].map((b) => BASE32[b & 31]).join("");
}

export async function recordDeletionRequest(signedRequest: string): Promise<{ url: string; confirmationCode: string }> {
  const cfg = metaConfig();
  if (!cfg) throw new AppError("Meta isn't set up on this server.", "meta_unavailable", 503);
  const parsed = parseSignedRequest(signedRequest, cfg.appSecret);
  if (!parsed) throw new UnauthenticatedError("Invalid signed request.");
  const userHash = createHmac("sha256", metaKey("deletion")).update(parsed.user_id).digest("hex");
  const code = newCode();
  await withAnonymous((tx) => tx.$executeRaw`SELECT app_meta_deletion_record(${userHash}, ${code})`);
  return { url: `${getEnv().APP_URL.replace(/\/$/, "")}/meta/deletion?code=${code}`, confirmationCode: code };
}

/** When a request with this code was received, or null. */
export async function deletionRequestDate(code: string): Promise<Date | null> {
  if (!CODE.test(code)) return null;
  const [row] = await withAnonymous((tx) => tx.$queryRaw<{ at: Date | null }[]>`SELECT app_meta_deletion_lookup(${code}) AS at`);
  return row?.at ?? null;
}
