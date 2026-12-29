import "server-only";
import { createId } from "@paralleldrive/cuid2";
import { isAuthError, mapMetaLead, nextRetryAt } from "@/domain/meta";
import { normalisePhone } from "@/domain/phone";
import { oddPhoneBlindIndex, phoneBlindIndex } from "@/server/crypto";
import type { Tx } from "@/server/db/context";
import { logger } from "@/server/logger";
import { MetaApiError, type MetaGraph } from "@/server/meta/graph";
import { leadCrypto } from "../shared";
import { metaTokens } from "./tokens";

/**
 * Turns one stored Meta "new lead" event into a GymPilot lead (docs/MARKETING_META.md D3, D14).
 * Shared by the webhook's after-response work, the jobs worker and the connect-time import. All
 * database work goes through the app_meta_* functions, each in its own short transaction; the Graph
 * call runs outside any transaction.
 */

/** Runs database work: withAnonymous in the web process, an owner-role transaction in jobs. */
export type MetaRunner = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;

export type ProcessResult = "created" | "repeat" | "exists" | "skipped" | "failed" | "not_claimed";

type Claim = { gym_id: string; connection_id: string; page_token_enc: string; leadgen_id: string; received_at: Date; attempts: number };

export async function processMetaEvent(run: MetaRunner, graph: MetaGraph, eventId: string, now = new Date()): Promise<ProcessResult> {
  const [claim] = await run((tx) => tx.$queryRaw<Claim[]>`SELECT * FROM app_meta_event_claim(${eventId})`);
  if (!claim) return "not_claimed";

  const fail = async (error: string, reconnect: boolean) => {
    // A refused token stays due: claims are refused until the gym reconnects, then it goes through.
    const next = reconnect ? now : nextRetryAt(claim.attempts, claim.received_at, now);
    await run((tx) => tx.$executeRaw`SELECT app_meta_event_fail(${eventId}, ${error}, ${next}, ${reconnect})`);
    return "failed" as const;
  };

  try {
    const pageToken = metaTokens(claim.gym_id, claim.connection_id).decPage(claim.page_token_enc);
    if (!pageToken) return await fail("No Page token", true);
    const lead = await graph.getLead(claim.leadgen_id, pageToken);
    const m = mapMetaLead(lead.field_data ?? [], lead.custom_disclaimer_responses);
    if (!m.phone) {
      await run((tx) => tx.$executeRaw`SELECT app_meta_event_skip(${eventId}, 'no phone')`);
      return "skipped";
    }
    const leadId = createId();
    const c = leadCrypto(claim.gym_id, leadId);
    const valid = normalisePhone(m.phone);
    const blind = valid ? phoneBlindIndex(claim.gym_id, valid)! : oddPhoneBlindIndex(claim.gym_id, m.phone);
    const created = Date.parse(lead.created_time);
    const platform = lead.platform === "ig" ? "ig" : "fb";
    const [row] = await run((tx) =>
      tx.$queryRaw<{ r: "created" | "repeat" | "exists" }[]>`
        SELECT app_meta_lead_create(${eventId}, ${leadId}, ${m.firstName}, ${m.lastName}, ${c.encPhone(valid ?? m.phone!)}, ${blind},
          ${m.email}, ${m.goal}, ${m.preferredTime}, ${m.consent}, ${c.encNote(m.note)},
          ${platform}, ${lead.form_id ?? null}, ${lead.ad_id ?? null}, ${lead.adset_id ?? null}, ${lead.campaign_id ?? null},
          ${lead.campaign_name ?? null}, ${m.test}, ${Number.isFinite(created) ? new Date(created) : now}, ${!valid}, ${m.whatsapp}) AS r`
    );
    return row.r;
  } catch (error) {
    if (error instanceof MetaApiError) {
      return fail(`Meta error ${error.code}`, isAuthError(error.code));
    }
    logger.error("meta lead processing failed", { eventId, error });
    return fail("Processing error", false);
  }
}
