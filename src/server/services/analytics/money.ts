import "server-only";
import { sharePct } from "@/domain/analytics";
import { addDays, dayBounds, diffDays, type DateString } from "@/domain/dates";
import type { DateRange } from "@/domain/reports";
import { BREAKDOWN_LABELS, type BreakdownKey } from "@/domain/revenue-compare";
import { inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { duesSummary } from "../billing/dues";
import { todayFor } from "../members/shared";
import { assertReports } from "../reports";
import { COVERS, DECIDED, NOT_HANDED_ON, NOT_TRIAL, RENEWED, RENEWED_IN_TIME } from "./shared";

/**
 * Analytics → Money: revenue per member, invoices paid on time, still to collect, discounts,
 * refunds, renewals coming up and what was sold against the period before. Test payments are left out.
 */

const KIND = `CASE WHEN i."membershipId" IS NOT NULL THEN 'memberships'
  WHEN EXISTS (SELECT 1 FROM "PtPackagePurchase" pp WHERE pp."invoiceId" = i.id) THEN 'pt'
  WHEN EXISTS (SELECT 1 FROM "ShopOrder" so WHERE so."invoiceId" = i.id) THEN 'shop'
  ELSE 'other' END`;

const NET_BY_KIND = `
  WITH mv AS (
    SELECT p."amountMinor" AS v, p."invoiceId" AS inv FROM "Payment" p
     WHERE p."deletedAt" IS NULL AND p.status <> 'VOID' AND NOT p."isTest" AND p."receivedAt" >= $1 AND p."receivedAt" < $2
    UNION ALL
    SELECT -r."amountMinor", p."invoiceId" FROM "Refund" r JOIN "Payment" p ON p.id = r."paymentId"
     WHERE NOT p."isTest" AND r."refundedAt" >= $1 AND r."refundedAt" < $2)
  SELECT ${KIND} AS kind, sum(mv.v)::bigint AS net FROM mv LEFT JOIN "Invoice" i ON i.id = mv.inv GROUP BY 1`;

/** Renewals coming up: windows of days from today. */
export const RENEWAL_WINDOWS = [
  { label: "In the next 7 days", from: 0, to: 7 },
  { label: "In 8 to 14 days", from: 8, to: 14 },
  { label: "In 15 to 30 days", from: 15, to: 30 },
] as const;

export async function renewalsAhead(ctx: TenantContext, today: DateString) {
  const ending = await inTenant(ctx, (tx) =>
    tx.$queryRawUnsafe<{ endDate: Date; worth: number }[]>(
      `SELECT s."endDate", COALESCE(p."priceMinor", s."priceMinor") AS worth
         FROM "Membership" s JOIN "Member" m ON m.id = s."memberId" AND m."deletedAt" IS NULL
         LEFT JOIN "MembershipPlan" p ON p.id = s."planId"
        WHERE ${COVERS("s", "$1::date")} AND s."endDate" <= $2::date AND NOT ${RENEWED("s")}`,
      today,
      addDays(today, 30)
    )
  );
  // Renewal rate of memberships that ended in the last 90 days, to estimate what will come in.
  const [rate] = await inTenant(ctx, (tx) =>
    tx.$queryRawUnsafe<{ ended: number; renewed: number }[]>(
      `SELECT count(*)::int AS ended, count(*) FILTER (WHERE ${RENEWED_IN_TIME("s")})::int AS renewed FROM "Membership" s
        WHERE s.status <> 'CANCELLED' AND ${NOT_TRIAL("s")} AND EXISTS (SELECT 1 FROM "Member" dm WHERE dm.id = s."memberId" AND dm."deletedAt" IS NULL) AND s."endDate" >= $1::date AND s."endDate" < $2::date AND ${NOT_HANDED_ON("s")} AND ${DECIDED("s", "$2::date")}`,
      addDays(today, -90),
      today
    )
  );
  const days = (d: Date) => diffDays(today, d.toISOString().slice(0, 10));
  const windows = RENEWAL_WINDOWS.map((w) => {
    const rows = ending.filter((e) => days(e.endDate) >= w.from && days(e.endDate) <= w.to);
    return { label: w.label, count: rows.length, worthMinor: rows.reduce((s, r) => s + Number(r.worth), 0) };
  });
  const count = ending.length;
  const worthMinor = windows.reduce((s, w) => s + w.worthMinor, 0);
  const renewalRate = sharePct(rate?.renewed ?? 0, rate?.ended ?? 0);
  return { count, worthMinor, renewalRate, expectedMinor: renewalRate === null ? null : Math.round((worthMinor * renewalRate) / 100), windows };
}

export async function moneyAnalytics(ctx: TenantContext, range: DateRange) {
  assertReports(ctx);
  const tz = ctx.gym.timezone;
  const today = todayFor(ctx);
  const days = diffDays(range.from, range.to) + 1;
  const start = dayBounds(range.from, tz).start;
  const end = dayBounds(range.to, tz).end;
  const prevStart = dayBounds(addDays(range.from, -days), tz).start;

  const data = await inTenant(ctx, async (tx) => {
    const now = await tx.$queryRawUnsafe<{ kind: BreakdownKey; net: bigint }[]>(NET_BY_KIND, start, end);
    const before = await tx.$queryRawUnsafe<{ kind: BreakdownKey; net: bigint }[]>(NET_BY_KIND, prevStart, start);
    const [active] = await tx.$queryRawUnsafe<{ n: number }[]>(
      `SELECT count(DISTINCT s."memberId")::int AS n FROM "Membership" s JOIN "Member" m ON m.id = s."memberId" AND m."deletedAt" IS NULL WHERE ${COVERS("s", "$1::date")}`,
      range.to
    );
    // Invoices due in the period (and already due): paid in full by the end of their due date?
    const [onTime] = await tx.$queryRawUnsafe<{ due: number; onTime: number }[]>(
      `SELECT count(*)::int AS due,
              count(*) FILTER (WHERE (SELECT COALESCE(sum(p."amountMinor"), 0) FROM "Payment" p
                                       WHERE p."invoiceId" = i.id AND p."deletedAt" IS NULL AND p.status <> 'VOID'
                                         AND (p."receivedAt" AT TIME ZONE $3)::date <= i."dueDate") >= i."totalMinor")::int AS "onTime"
         FROM "Invoice" i
        WHERE i."deletedAt" IS NULL AND i.status <> 'VOID' AND NOT i."isTest" AND i."totalMinor" > 0
          AND i."dueDate" >= $1::date AND i."dueDate" <= $2::date`,
      range.from,
      range.to < today ? range.to : addDays(today, -1),
      tz
    );
    const [discounts] = await tx.$queryRawUnsafe<{ total: bigint | null; n: number; gross: bigint | null }[]>(
      `SELECT sum("discountMinor")::bigint AS total, count(*) FILTER (WHERE "discountMinor" > 0)::int AS n, sum("subtotalMinor" + "discountMinor")::bigint AS gross
         FROM "Invoice" WHERE "deletedAt" IS NULL AND status <> 'VOID' AND NOT "isTest" AND "issuedAt" >= $1 AND "issuedAt" < $2`,
      start,
      end
    );
    const [refunds] = await tx.$queryRawUnsafe<{ total: bigint | null; n: number }[]>(
      `SELECT sum(r."amountMinor")::bigint AS total, count(*)::int AS n FROM "Refund" r JOIN "Payment" p ON p.id = r."paymentId"
        WHERE NOT p."isTest" AND r."refundedAt" >= $1 AND r."refundedAt" < $2`,
      start,
      end
    );
    return { now, before, active: active?.n ?? 0, onTime, discounts, refunds };
  });

  const nowBy = new Map(data.now.map((r) => [r.kind, Number(r.net)]));
  const beforeBy = new Map(data.before.map((r) => [r.kind, Number(r.net)]));
  const net = [...nowBy.values()].reduce((a, b) => a + b, 0);
  const netBefore = [...beforeBy.values()].reduce((a, b) => a + b, 0);
  const dues = await duesSummary(ctx);
  const discountMinor = Number(data.discounts?.total ?? 0);

  return {
    days,
    netMinor: net,
    netBeforeMinor: netBefore,
    changePct: netBefore > 0 ? Math.round(((net - netBefore) / netBefore) * 1000) / 10 : null,
    activeMembers: data.active,
    perMemberMinor: data.active > 0 ? Math.round(net / data.active) : null,
    onTime: { pct: sharePct(data.onTime?.onTime ?? 0, data.onTime?.due ?? 0), due: data.onTime?.due ?? 0 },
    dues: dues.totals,
    discounts: { minor: discountMinor, sales: data.discounts?.n ?? 0, pct: sharePct(discountMinor, Number(data.discounts?.gross ?? 0)) },
    refunds: { minor: Number(data.refunds?.total ?? 0), count: data.refunds?.n ?? 0 },
    byKind: (Object.keys(BREAKDOWN_LABELS) as BreakdownKey[])
      .map((k) => ({ key: k, label: BREAKDOWN_LABELS[k], nowMinor: nowBy.get(k) ?? 0, beforeMinor: beforeBy.get(k) ?? 0 }))
      .filter((r) => r.nowMinor !== 0 || r.beforeMinor !== 0),
    renewals: await renewalsAhead(ctx, today),
  };
}
