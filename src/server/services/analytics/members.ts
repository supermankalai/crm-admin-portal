import "server-only";
import { addDays, diffDays, toDateString, type DateString } from "@/domain/dates";
import { inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { memberCrypto, todayFor } from "../members/shared";
import { assertReports } from "../reports";
import { addMonths, COVERS, DECIDED, NOT_HANDED_ON, firstOfMonth, monthEnd, MONTHLY_MEMBERS_SQL, MONTHLY_REVENUE_SQL, monthsBack, NOT_TRIAL, pctOf, RENEWED_IN_TIME, type MonthRow } from "./shared";

/**
 * Analytics → Members: joined and left each month, who stays (by joining month), average stay,
 * what a member is worth, who the members are, and each plan's renewal rate.
 */

export const AGE_BANDS = ["Under 18", "18–24", "25–34", "35–44", "45 and over", "Not given"] as const;
export type AgeBand = (typeof AGE_BANDS)[number];

export function ageBand(dob: string | null, today: DateString): AgeBand {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return "Not given";
  const [y, m, d] = dob.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  const age = ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
  if (age < 0 || age > 120) return "Not given";
  return age < 18 ? "Under 18" : age < 25 ? "18–24" : age < 35 ? "25–34" : age < 45 ? "35–44" : "45 and over";
}

/** Months between two dates, to one decimal (30.44 days a month). */
const monthsBetween = (a: DateString, b: DateString) => Math.round((diffDays(a, b) / 30.44) * 10) / 10;

export async function loadMonthRows(ctx: TenantContext, count: number): Promise<{ today: DateString; rows: MonthRow[] }> {
  const today = todayFor(ctx);
  const months = monthsBack(today, count);
  const raw = await inTenant(ctx, (tx) => tx.$queryRawUnsafe<MonthRow[]>(MONTHLY_MEMBERS_SQL, months[0], months.at(-1)!, today));
  return { today, rows: raw };
}

export async function loadMonthlyRevenue(ctx: TenantContext, months: DateString[]): Promise<number[]> {
  const start = new Date(`${months[0]}T00:00:00Z`);
  // A day of slack before the first month covers time zones east of UTC; the grouping is by local month.
  const raw = await inTenant(ctx, (tx) => tx.$queryRawUnsafe<{ k: string; net: bigint }[]>(MONTHLY_REVENUE_SQL, ctx.gym.timezone, new Date(start.getTime() - 86_400_000)));
  const by = new Map(raw.map((r) => [r.k, Number(r.net)]));
  return months.map((m) => by.get(m) ?? 0);
}

export async function membersAnalytics(ctx: TenantContext) {
  assertReports(ctx);
  const { today, rows } = await loadMonthRows(ctx, 12);
  const months = rows.map((r) => r.f);
  const revenue = await loadMonthlyRevenue(ctx, months);

  const data = await inTenant(ctx, async (tx) => {
    // Members who left (nothing covering today or later): how long they stayed.
    const stays = await tx.$queryRawUnsafe<{ fs: Date; le: Date }[]>(
      `SELECT min(s."startDate") AS fs, max(s."endDate") AS le
         FROM "Membership" s JOIN "Member" m ON m.id = s."memberId" AND m."deletedAt" IS NULL
        WHERE s.status <> 'CANCELLED' AND ${NOT_TRIAL("s")}
        GROUP BY s."memberId" HAVING max(s."endDate") < $1::date`,
      today
    );
    // Who stays: per joining month (the 6 before this one), share still active k months later.
    const cohortMonths = monthsBack(today, 7).slice(0, 6);
    const cohorts = await tx.$queryRawUnsafe<{ f: string; joined: number; k1: number; k2: number; k3: number; k4: number; k5: number; k6: number }[]>(
      `WITH firsts AS (
         SELECT s."memberId", min(s."startDate") AS fs FROM "Membership" s JOIN "Member" m ON m.id = s."memberId" AND m."deletedAt" IS NULL
          WHERE s.status <> 'CANCELLED' AND ${NOT_TRIAL("s")} GROUP BY 1),
       c AS (SELECT "memberId", date_trunc('month', fs)::date AS f FROM firsts WHERE fs >= $1::date AND fs < $2::date)
       SELECT to_char(c.f, 'YYYY-MM-DD') AS f, count(*)::int AS joined,
         ${[1, 2, 3, 4, 5, 6]
           .map(
             (k) => `count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Membership" s WHERE s."memberId" = c."memberId" AND s.status <> 'CANCELLED' AND ${NOT_TRIAL("s")}
                AND s."startDate" <= (c.f + interval '${k + 1} month' - interval '1 day')::date AND s."endDate" >= (c.f + interval '${k + 1} month' - interval '1 day')::date))::int AS k${k}`
           )
           .join(",\n")}
         FROM c GROUP BY c.f ORDER BY c.f`,
      cohortMonths[0],
      firstOfMonth(today)
    );
    // Who the members are: everyone active today.
    const people = await tx.$queryRawUnsafe<{ id: string; dob: string | null; gender: string | null }[]>(
      `SELECT DISTINCT m.id, m."dateOfBirthEnc" AS dob, m.gender::text AS gender FROM "Member" m JOIN "Membership" s ON s."memberId" = m.id
        WHERE m."deletedAt" IS NULL AND ${COVERS("s", "$1::date")}`,
      today
    );
    // Plans: members on each plan today, and renewals of memberships that ended in the last 12 months.
    const plans = await tx.$queryRawUnsafe<{ id: string; name: string; priceMinor: number; durationDays: number; members: number; ended: number; renewed: number }[]>(
      `SELECT p.id, p.name, p."priceMinor", p."durationDays",
              (SELECT count(DISTINCT s."memberId") FROM "Membership" s JOIN "Member" m ON m.id = s."memberId" AND m."deletedAt" IS NULL
                WHERE s."planId" = p.id AND ${COVERS("s", "$1::date")})::int AS members,
              (SELECT count(*) FROM "Membership" s WHERE s."planId" = p.id AND s.status <> 'CANCELLED' AND NOT s."isTest" AND EXISTS (SELECT 1 FROM "Member" dm WHERE dm.id = s."memberId" AND dm."deletedAt" IS NULL)
                AND s."endDate" >= $2::date AND s."endDate" < $1::date AND ${NOT_HANDED_ON("s")} AND ${DECIDED("s", "$1::date")})::int AS ended,
              (SELECT count(*) FROM "Membership" s WHERE s."planId" = p.id AND s.status <> 'CANCELLED' AND NOT s."isTest" AND EXISTS (SELECT 1 FROM "Member" dm WHERE dm.id = s."memberId" AND dm."deletedAt" IS NULL)
                AND s."endDate" >= $2::date AND s."endDate" < $1::date AND ${NOT_HANDED_ON("s")} AND ${RENEWED_IN_TIME("s")})::int AS renewed
         FROM "MembershipPlan" p WHERE p.type <> 'TRIAL'`,
      today,
      months[0]
    );
    return { stays, cohorts, cohortMonths, people, plans };
  });

  const last = rows.at(-1)!;
  const prev = rows.at(-2)!;
  const arpm = revenue.map((r, i) => (rows[i].active > 0 ? Math.round(r / rows[i].active) : 0));
  const stayMonths = data.stays.map((s) => monthsBetween(toDateString(s.fs), addDays(toDateString(s.le), 1)));
  const averageStay = stayMonths.length ? Math.round((stayMonths.reduce((a, b) => a + b, 0) / stayMonths.length) * 10) / 10 : null;
  // A month's revenue per member: the last complete month, else this one.
  const arpmNow = arpm.at(-2) || arpm.at(-1) || 0;

  const ages = new Map<AgeBand, number>(AGE_BANDS.map((b) => [b, 0]));
  const genders = { Men: 0, Women: 0, Other: 0, "Not given": 0 };
  for (const p of data.people) {
    const dob = p.dob ? memberCrypto(ctx.gym.id, p.id).dec("dateOfBirth", p.dob) : null;
    const band = ageBand(dob, today);
    ages.set(band, (ages.get(band) ?? 0) + 1);
    const g = p.gender === "MALE" ? "Men" : p.gender === "FEMALE" ? "Women" : p.gender === "OTHER" ? "Other" : "Not given";
    genders[g]++;
  }
  const activeNow = data.people.length;

  return {
    today,
    months: rows.map((r, i) => ({ ...r, revenueMinor: revenue[i], arpmMinor: arpm[i], partial: i === rows.length - 1 })),
    now: {
      joined: last.joined,
      joinedBefore: prev.joined,
      left: last.left,
      leftBefore: prev.left,
      net: last.joined - last.left,
      active: activeNow,
      averageStay,
      leftCount: stayMonths.length,
      worthMinor: averageStay !== null ? Math.round(arpmNow * averageStay) : null,
      arpmMinor: arpmNow,
      renewal: pctOf(last.renewed, last.ended),
      renewalBefore: pctOf(prev.renewed, prev.ended),
    },
    cohorts: data.cohortMonths.map((f) => {
      const c = data.cohorts.find((x) => x.f === f);
      const ks = [c?.k1, c?.k2, c?.k3, c?.k4, c?.k5, c?.k6];
      return {
        month: f,
        joined: c?.joined ?? 0,
        // Only months that have finished count.
        stayed: ks.map((v, i) => (!c || monthEnd(addMonths(f, i + 1)) >= today ? null : pctOf(v ?? 0, c.joined))),
      };
    }),
    ages: [...ages.entries()].filter(([b, n]) => n > 0 || b !== "Under 18").map(([band, n]) => ({ band, n })),
    genders: Object.entries(genders)
      .filter(([g, n]) => n > 0 || g === "Men" || g === "Women")
      .map(([g, n]) => ({ gender: g, n })),
    activeNow,
    plans: data.plans
      .filter((p) => p.members > 0 || p.ended > 0)
      .map((p) => ({
        id: p.id,
        name: p.name,
        members: p.members,
        share: pctOf(p.members, activeNow),
        renewal: pctOf(p.renewed, p.ended),
        ended: p.ended,
        perMonthMinor: p.durationDays > 0 ? Math.round(p.priceMinor / Math.max(1, Math.round(p.durationDays / 30))) : null,
      }))
      .sort((a, b) => b.members - a.members),
  };
}
