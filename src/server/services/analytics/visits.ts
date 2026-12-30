import "server-only";
import { FREQUENCY_BUCKETS, frequencyBucket, frequencyWindow, perWeek, sharePct, type FrequencyKey } from "@/domain/analytics";
import { addDays, dayBounds, diffDays, type DateString } from "@/domain/dates";
import type { DateRange } from "@/domain/reports";
import { inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { assertReports } from "../reports";
import { IN_USE } from "./shared";

/**
 * Analytics → Visits: how often members came in the period. The members counted are those with a
 * membership in use (active, not paused) on the period's last day; check-ins are allowed ones.
 */

async function frequency(ctx: TenantContext, range: DateRange) {
  const tz = ctx.gym.timezone;
  const start = dayBounds(range.from, tz).start;
  const end = dayBounds(range.to, tz).end;
  const rows = await inTenant(ctx, (tx) =>
    tx.$queryRawUnsafe<{ id: string; n: number }[]>(
      `SELECT m.id, (SELECT count(DISTINCT (c."checkedInAt" AT TIME ZONE $4)::date) FROM "CheckIn" c WHERE c."memberId" = m.id AND c.result = 'ALLOWED' AND c."checkedInAt" >= $2 AND c."checkedInAt" < $3)::int AS n
         FROM "Member" m WHERE m."deletedAt" IS NULL AND NOT m.prospect
          AND EXISTS (SELECT 1 FROM "Membership" s WHERE s."memberId" = m.id AND ${IN_USE("s", "$1::date")})`,
      range.to,
      start,
      end,
      tz
    )
  );
  const days = diffDays(range.from, range.to) + 1;
  const counts = new Map<FrequencyKey, number>(FREQUENCY_BUCKETS.map((b) => [b.key, 0]));
  let visits = 0;
  for (const r of rows) {
    counts.set(frequencyBucket(r.n, days), (counts.get(frequencyBucket(r.n, days)) ?? 0) + 1);
    visits += r.n;
  }
  const members = rows.length;
  return {
    members,
    came: rows.filter((r) => r.n > 0).length,
    visits,
    perWeek: members ? Math.round(perWeek(visits / members, days) * 10) / 10 : 0,
    rare: (counts.get("none") ?? 0) + (counts.get("under1") ?? 0),
    buckets: FREQUENCY_BUCKETS.map((b) => ({ key: b.key, label: b.label, n: counts.get(b.key) ?? 0, share: sharePct(counts.get(b.key) ?? 0, members) })),
  };
}

export async function visitsAnalytics(ctx: TenantContext, range: DateRange) {
  assertReports(ctx);
  const days = diffDays(range.from, range.to) + 1;
  const before: DateRange = { from: addDays(range.from, -days), to: addDays(range.from, -1) };
  // One after another: each query holds a pooled connection.
  const now = await frequency(ctx, range);
  const prev = await frequency(ctx, before);
  // "How often" over a short period (e.g. "This month" on the 2nd) would put one visit at 3.5 a week.
  const window = frequencyWindow(range);
  const often = window === range ? now : await frequency(ctx, window);
  return { now, before: prev, days, often, frequencyDays: diffDays(window.from, window.to) + 1, frequencyFrom: window.from };
}

/** Visits a week per member and the rare visitors, the last 30 days against the 30 before (Overview). */
export async function visitsTrend(ctx: TenantContext, today: DateString) {
  const range = { from: addDays(today, -29), to: today };
  const prevRange = { from: addDays(today, -59), to: addDays(today, -30) };
  const now = await frequency(ctx, range);
  const prev = await frequency(ctx, prevRange);
  return { now, before: prev };
}
