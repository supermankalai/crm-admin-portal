import "server-only";
import { addDays, fromDateString, localDate, type DateString } from "@/domain/dates";
import { isAuthError, moneyFromMeta } from "@/domain/meta";
import { recordAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { ValidationError } from "@/server/errors";
import { MetaApiError, type MetaGraph, type MetaInsightRow } from "@/server/meta/graph";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { assertMarketing } from "../shared";
import type { MetaRunner } from "./process";
import { metaTokens } from "./tokens";

/** Daily ad spend per ad, for cost per lead and per joiner (docs/MARKETING_META.md D7). */

/** Days re-read on every sync: Meta keeps adjusting recent days' numbers. */
export const SPEND_SYNC_DAYS = 7;
const REFRESH_EVERY_MS = 10 * 60_000;

type SpendConnection = { id: string; gymId: string; adAccountId: string | null; adAccountCurrency: string | null; userTokenEnc: string | null };

const int = (v: string | undefined) => {
  const n = Number.parseInt(v ?? "0", 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 2_000_000_000) : 0;
};

/** Leads Meta counted for the ad. "lead" already includes on-Facebook leads, so it wins when both appear. */
function metaLeadCount(actions: MetaInsightRow["actions"]): number {
  const find = (type: string) => actions?.find((a) => a.action_type === type);
  return int((find("lead") ?? find("onsite_conversion.lead_grouped"))?.value);
}

/**
 * Reads the last 7 days from Meta (outside any transaction), then replaces the gym's rows for those
 * days in one. Returns the number of rows stored.
 */
export async function syncSpend(run: MetaRunner, graph: MetaGraph, conn: SpendConnection, today: DateString, now = new Date()): Promise<number> {
  const token = metaTokens(conn.gymId, conn.id).decUser(conn.userTokenEnc);
  const since = addDays(today, -(SPEND_SYNC_DAYS - 1));
  // Without a token or account there is nothing to read: keep the stored rows rather than wipe them.
  if (!conn.adAccountId || !token) return 0;
  const rows = await graph.adInsights(conn.adAccountId, token, since, today);
  const data = rows
    .filter((r) => r.ad_id && r.date_start >= since && r.date_start <= today)
    .map((r) => ({
      gymId: conn.gymId,
      date: fromDateString(r.date_start),
      adId: r.ad_id.slice(0, 40),
      adName: (r.ad_name ?? "").slice(0, 200),
      adsetId: (r.adset_id ?? "").slice(0, 40),
      adsetName: (r.adset_name ?? "").slice(0, 200),
      campaignId: (r.campaign_id ?? "").slice(0, 40),
      campaignName: (r.campaign_name ?? "").slice(0, 200),
      spendMinor: moneyFromMeta(r.spend ?? "0"),
      currency: (r.account_currency ?? conn.adAccountCurrency ?? "").slice(0, 3).toUpperCase(),
      impressions: int(r.impressions),
      clicks: int(r.clicks),
      metaLeads: metaLeadCount(r.actions),
    }));
  await run(async (tx) => {
    await tx.metaAdSpendDaily.deleteMany({ where: { gymId: conn.gymId, date: { gte: fromDateString(since), lte: fromDateString(today) } } });
    if (data.length) await tx.metaAdSpendDaily.createMany({ data, skipDuplicates: true });
    await tx.metaConnection.update({ where: { id: conn.id }, data: { lastSpendSyncAt: now }, select: { id: true } });
  });
  return data.length;
}

/** "Refresh now" on the Meta tab: at most once every 10 minutes per gym. */
export async function refreshSpend(ctx: TenantContext, graph: MetaGraph, now = new Date()): Promise<void> {
  assertCan(ctx, "marketing.manage");
  assertMarketing(ctx);
  assertWritable(ctx);
  const conn = await inTenant(ctx, (tx) => tx.metaConnection.findUnique({ where: { gymId: ctx.gym.id } }));
  if (!conn || conn.status !== "CONNECTED") throw new ValidationError("Connect Facebook & Instagram first.");
  if (!conn.adAccountId) throw new ValidationError("Choose an ad account to see ad spend.");
  if (conn.lastSpendRefreshAt && now.getTime() - conn.lastSpendRefreshAt.getTime() < REFRESH_EVERY_MS) {
    throw new ValidationError("Refreshed a moment ago — try again in a few minutes.");
  }
  // Claim the slot first, so double clicks don't both call Meta.
  await inTenant(ctx, (tx) => tx.metaConnection.update({ where: { id: conn.id }, data: { lastSpendRefreshAt: now }, select: { id: true } }));
  const run: MetaRunner = (fn) => inTenant(ctx, (tx: Tx) => fn(tx));
  let rows: number;
  try {
    rows = await syncSpend(run, graph, conn, localDate(now, ctx.gym.timezone), now);
  } catch (error) {
    if (error instanceof MetaApiError) {
      if (isAuthError(error.code)) {
        await inTenant(ctx, (tx) =>
          tx.metaConnection.updateMany({ where: { id: conn.id, status: "CONNECTED" }, data: { status: "NEEDS_RECONNECT", statusReason: `Meta error ${error.code}`, statusChangedAt: new Date() } })
        );
      }
      throw new ValidationError(isAuthError(error.code) ? "Meta needs reconnecting before ad spend can be read." : "Meta didn't answer — try again in a few minutes.");
    }
    throw error;
  }
  await inTenant(ctx, (tx) => recordAudit(tx, ctx, { action: "meta.spend_refreshed", entityType: "MetaConnection", entityId: conn.id, changes: { rows } }));
}
