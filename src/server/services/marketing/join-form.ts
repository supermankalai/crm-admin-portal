import "server-only";
import { createId } from "@paralleldrive/cuid2";
import { sourceFromParam } from "@/domain/marketing";
import { normalisePhone } from "@/domain/phone";
import { parseReferralCode } from "@/domain/referral";
import { computeSubscriptionAccess, type GymStatus, type SubscriptionStatus } from "@/domain/subscription-access";
import type { JoinFormInput } from "@/lib/validation/marketing";
import { encryptField, phoneBlindIndex } from "@/server/crypto";
import { withAnonymous } from "@/server/db/context";
import { enforce, hashIdentifier, RATE_LIMITS } from "@/server/security/rate-limit";
import type { RequestMeta } from "@/server/security/request-meta";

/**
 * The public join page, /join/{gymSlug} (docs/MARKETING.md D10–D12). Nobody is signed in: the page
 * reads the gym's public fields and writes a lead through two narrow SECURITY DEFINER functions.
 * Every outcome a visitor could probe (closed, honeypot, repeat) answers the same "ok".
 */

type LookupRow = {
  gym_id: string;
  name: string;
  brand_color: string | null;
  form_enabled: boolean;
  gym_status: GymStatus;
  sub_status: SubscriptionStatus | null;
  trial_ends_at: Date | null;
  period_end: Date | null;
  feature: boolean;
};

async function lookup(slug: string) {
  if (!/^[a-z0-9-]{1,63}$/.test(slug)) return null;
  const [row] = await withAnonymous((tx) => tx.$queryRaw<LookupRow[]>`SELECT * FROM app_join_form_lookup(${slug})`);
  if (!row) return null;
  const subscription = row.sub_status && row.period_end ? { status: row.sub_status, currentPeriodEnd: row.period_end, trialEndsAt: row.trial_ends_at } : null;
  const open = row.form_enabled && row.feature && computeSubscriptionAccess(row.gym_status, subscription, new Date()).writable;
  return { gymId: row.gym_id, name: row.name, brandColor: row.brand_color, open };
}

export async function joinFormGym(slug: string): Promise<null | { gymId: string; name: string; brandColor: string | null; open: boolean }> {
  return lookup(slug);
}

export async function submitJoinForm(slug: string, input: JoinFormInput, meta: RequestMeta): Promise<"ok"> {
  const phone = normalisePhone(input.phone);
  // Limits first, so probing (even of closed or unknown gyms) costs the same.
  await enforce([
    [RATE_LIMITS.joinFormIp, hashIdentifier(meta.ip ?? "unknown")],
    ...(phone ? [[RATE_LIMITS.joinFormPhone, slug, hashIdentifier(phone)] as [typeof RATE_LIMITS.joinFormPhone, string, string]] : []),
  ]);
  if (input.website) return "ok";
  const gym = await lookup(slug);
  if (!gym?.open || !phone) return "ok";

  const id = createId();
  const [first, ...rest] = input.name.trim().split(/\s+/);
  const phoneEnc = encryptField(phone, { gymId: gym.gymId, model: "Lead", field: "phone", recordId: id });
  const bi = phoneBlindIndex(gym.gymId, phone)!;
  const source = sourceFromParam(input.src) ?? "WEBSITE_FORM";
  // A member's code: the lead is theirs (source Referral) when the database finds them.
  const ref = input.ref ? parseReferralCode(input.ref) : null;
  await withAnonymous((tx) =>
    tx.$queryRaw`SELECT app_join_form_submit(${id}, ${gym.gymId}, ${first}, ${rest.join(" ")}, ${phoneEnc}, ${bi},
      ${input.goal}, ${input.preferredTime}, ${input.consent}, ${source}, ${input.c}, ${input.whatsappUpdates},
      ${ref?.memberNumber ?? null}::integer, ${ref?.name ?? null})`
  );
  return "ok";
}
