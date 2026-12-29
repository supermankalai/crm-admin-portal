import "server-only";
import { addDays, dayBounds, fromDateString, localDate, toDateString, type DateString } from "@/domain/dates";
import { WA_KINDS, type WaKind } from "@/domain/whatsapp";
import { ValidationError } from "@/server/errors";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { WhatsAppApiError, type WhatsAppGraph } from "@/server/whatsapp/graph";
import { isAuthError } from "@/domain/meta";
import { assertMarketing } from "../marketing/shared";
import { whatsappCrypto, type WaRunner } from "./shared";

/**
 * Messages sent and what Meta charged (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md,
 * "Usage"). Meta's pricing_analytics is approximate; the gym's Meta invoice is the real bill.
 */

const SYNC_DAYS = 35;
const REFRESH_EVERY_MS = 10 * 60_000;

/** Replace the last 35 days of daily cost rows from Meta. Returns how many rows were stored. */
export async function syncUsage(run: WaRunner, graph: WhatsAppGraph, conn: { id: string; gymId: string; wabaId: string; token: string; currency: string | null }, now = new Date()): Promise<number> {
  const startDay = addDays(toDateString(now), -SYNC_DAYS);
  const rows = await graph.pricing(conn.wabaId, conn.token, fromDateString(startDay).getTime() / 1000, now.getTime() / 1000);
  // One row per day and category (Meta may split a day; add them up).
  const merged = new Map<string, { date: DateString; category: string; volume: number; cost: number }>();
  for (const r of rows) {
    const key = `${r.date}|${r.category}`;
    const prev = merged.get(key);
    merged.set(key, prev ? { ...prev, volume: prev.volume + r.volume, cost: prev.cost + r.cost } : { ...r });
  }
  const currency = conn.currency ?? "USD";
  await run(async (tx) => {
    await tx.whatsAppUsageDaily.deleteMany({ where: { gymId: conn.gymId, date: { gte: fromDateString(startDay) } } });
    if (merged.size) {
      await tx.whatsAppUsageDaily.createMany({
        data: [...merged.values()].map((r) => ({ gymId: conn.gymId, date: fromDateString(r.date), category: r.category.slice(0, 40), volume: r.volume, costMinor: Math.round(r.cost * 100), currency })),
      });
    }
    await tx.whatsAppConnection.update({ where: { id: conn.id }, data: { lastUsageSyncAt: now }, select: { id: true } });
  });
  return merged.size;
}

/** "Refresh now" on the usage card: at most every 10 minutes per gym. */
export async function refreshUsage(ctx: TenantContext, graph: WhatsAppGraph, now = new Date()): Promise<number> {
  assertCan(ctx, "marketing.manage");
  assertMarketing(ctx);
  assertWritable(ctx);
  const conn = await inTenant(ctx, (tx) => tx.whatsAppConnection.findUnique({ where: { gymId: ctx.gym.id } }));
  const token = conn && conn.status !== "DISCONNECTED" ? whatsappCrypto(ctx.gym.id, conn.id).decToken(conn.tokenEnc) : null;
  if (!conn || !token) throw new ValidationError("Connect WhatsApp first.");
  if (conn.lastUsageRefreshAt && now.getTime() - conn.lastUsageRefreshAt.getTime() < REFRESH_EVERY_MS) {
    throw new ValidationError("Refreshed a moment ago — try again in a few minutes.");
  }
  // Claim the slot first, so double clicks don't both call Meta.
  await inTenant(ctx, (tx) => tx.whatsAppConnection.update({ where: { id: conn.id }, data: { lastUsageRefreshAt: now }, select: { id: true } }));
  try {
    return await syncUsage((fn) => inTenant(ctx, fn), graph, { id: conn.id, gymId: ctx.gym.id, wabaId: conn.wabaId, token, currency: conn.currency }, now);
  } catch (error) {
    if (error instanceof WhatsAppApiError) {
      throw new ValidationError(error.code !== null && isAuthError(error.code) ? "WhatsApp needs reconnecting before usage can be read." : "Meta didn't answer — try again in a few minutes.");
    }
    throw error;
  }
}

export type UsageView = {
  byKind: { kind: WaKind; sent: number; delivered: number; read: number; failed: number }[];
  cost: { category: string; volume: number; costMinor: number }[];
  totalCostMinor: number;
  currency: string | null;
  syncedAt: Date | null;
  /** Leads who replied on WhatsApp in the month. */
  leadsReplied: number;
};

/** The first and last day of this or last month in the gym's time zone. */
function monthRange(today: DateString, month: "this" | "last"): { from: DateString; to: DateString } {
  const [y, m] = today.split("-").map(Number);
  const first = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, "0")}-01` as DateString;
  const thisFirst = first(y, m);
  if (month === "this") return { from: thisFirst, to: today };
  const lastFirst = m === 1 ? first(y - 1, 12) : first(y, m - 1);
  return { from: lastFirst, to: addDays(thisFirst, -1) };
}

export async function usageView(ctx: TenantContext, month: "this" | "last", now = new Date()): Promise<UsageView> {
  assertCan(ctx, "leads.view");
  assertMarketing(ctx);
  const tz = ctx.gym.timezone;
  const { from, to } = monthRange(localDate(now, tz), month);
  const range = { gte: dayBounds(from, tz).start, lte: dayBounds(to, tz).end };
  return inTenant(ctx, async (tx) => {
    const groups = await tx.whatsAppMessage.groupBy({ by: ["kind", "status"], where: { createdAt: range }, _count: { _all: true } });
    const byKind = WA_KINDS.map((kind) => {
      const n = (statuses: string[]) => groups.filter((g) => g.kind === kind && statuses.includes(g.status)).reduce((s, g) => s + g._count._all, 0);
      return { kind, sent: n(["SENT", "DELIVERED", "READ"]), delivered: n(["DELIVERED", "READ"]), read: n(["READ"]), failed: n(["FAILED"]) };
    });
    const rows = await tx.whatsAppUsageDaily.findMany({ where: { date: { gte: fromDateString(from), lte: fromDateString(to) } }, select: { category: true, volume: true, costMinor: true, currency: true } });
    const byCategory = new Map<string, { category: string; volume: number; costMinor: number }>();
    for (const r of rows) {
      const c = byCategory.get(r.category) ?? { category: r.category, volume: 0, costMinor: 0 };
      byCategory.set(r.category, { ...c, volume: c.volume + r.volume, costMinor: c.costMinor + r.costMinor });
    }
    const cost = [...byCategory.values()].sort((a, b) => b.costMinor - a.costMinor);
    const conn = await tx.whatsAppConnection.findUnique({ where: { gymId: ctx.gym.id }, select: { currency: true, lastUsageSyncAt: true } });
    const leadsReplied = await tx.lead.count({ where: { waRepliedAt: range } });
    return {
      byKind,
      cost,
      totalCostMinor: cost.reduce((s, c) => s + c.costMinor, 0),
      currency: rows[0]?.currency ?? conn?.currency ?? null,
      syncedAt: conn?.lastUsageSyncAt ?? null,
      leadsReplied,
    };
  });
}
