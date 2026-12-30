import "server-only";
import { sharePct } from "@/domain/analytics";
import { dayBounds } from "@/domain/dates";
import { LEAD_SOURCE_LABELS, LOST_REASON_LABELS, type LeadSource, type LostReason } from "@/domain/marketing";
import { ROLE_LABELS } from "@/domain/permissions";
import type { DateRange } from "@/domain/reports";
import { inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { assertReports } from "../reports";

/**
 * Analytics → Enquiries: enquiries created in the period (Meta test leads left out) and what
 * became of them: trial booked, came for it, joined. Meta lead-form enquiries are their own
 * source row, with the ad spend for the period.
 */

const META = "Meta lead ads";

type LeadRow = { source: LeadSource; meta: boolean; trial: boolean; came: boolean; joined: boolean; createdAt: Date; joinedAt: Date | null; lostReason: LostReason | null; staffId: string | null };

export async function enquiriesAnalytics(ctx: TenantContext, range: DateRange) {
  assertReports(ctx);
  const tz = ctx.gym.timezone;
  const start = dayBounds(range.from, tz).start;
  const end = dayBounds(range.to, tz).end;

  const data = await inTenant(ctx, async (tx) => {
    const leads = await tx.$queryRawUnsafe<LeadRow[]>(
      `SELECT l.source, l."metaLeadId" IS NOT NULL AS meta,
              (l."trialMembershipId" IS NOT NULL OR l."trialVisitedAt" IS NOT NULL OR l.stage IN ('TRIAL_BOOKED', 'TRIAL_VISITED')
                 OR EXISTS (SELECT 1 FROM "LeadActivity" a WHERE a."leadId" = l.id AND a.kind = 'TRIAL_BOOKED')) AS trial,
              (l."trialVisitedAt" IS NOT NULL OR l.stage = 'TRIAL_VISITED') AS came,
              (l."joinedAt" IS NOT NULL OR l.stage = 'JOINED') AS joined,
              l."createdAt", l."joinedAt", CASE WHEN l.stage = 'LOST' THEN l."lostReason" END AS "lostReason", l."assignedToStaffId" AS "staffId"
         FROM "Lead" l WHERE NOT l."metaTest" AND l."createdAt" >= $1 AND l."createdAt" < $2`,
      start,
      end
    );
    const [spend] = await tx.$queryRawUnsafe<{ total: bigint | null }[]>(`SELECT sum("spendMinor")::bigint AS total FROM "MetaAdSpendDaily" WHERE date >= $1::date AND date <= $2::date`, range.from, range.to);
    const touches = await tx.$queryRawUnsafe<{ staffId: string; n: number }[]>(
      `SELECT a."staffId", count(*)::int AS n FROM "LeadActivity" a
        WHERE NOT a.automatic AND a.kind IN ('CALL', 'WHATSAPP') AND a."staffId" IS NOT NULL AND a.at >= $1 AND a.at < $2 GROUP BY 1`,
      start,
      end
    );
    const ids = [...new Set([...leads.map((l) => l.staffId), ...touches.map((t) => t.staffId)].filter((x): x is string => !!x))];
    const staff = ids.length ? await tx.staffMember.findMany({ where: { id: { in: ids } }, select: { id: true, role: true, user: { select: { name: true } } } }) : [];
    return { leads, spendMinor: Number(spend?.total ?? 0), touches, staff };
  });

  const { leads } = data;
  const total = leads.length;
  const trial = leads.filter((l) => l.trial).length;
  const came = leads.filter((l) => l.came).length;
  const joined = leads.filter((l) => l.joined).length;
  const joinDays = leads.filter((l) => l.joined && l.joinedAt).map((l) => (l.joinedAt!.getTime() - l.createdAt.getTime()) / 86_400_000);

  const bySource = new Map<string, { label: string; enquiries: number; joined: number; spendMinor: number | null }>();
  for (const l of leads) {
    const label = l.meta ? META : LEAD_SOURCE_LABELS[l.source];
    const row = bySource.get(label) ?? { label, enquiries: 0, joined: 0, spendMinor: null };
    row.enquiries++;
    if (l.joined) row.joined++;
    bySource.set(label, row);
  }
  if (data.spendMinor > 0) {
    const row = bySource.get(META) ?? { label: META, enquiries: 0, joined: 0, spendMinor: null };
    row.spendMinor = data.spendMinor;
    bySource.set(META, row);
  }

  const lost = new Map<LostReason, number>();
  for (const l of leads) if (l.lostReason) lost.set(l.lostReason, (lost.get(l.lostReason) ?? 0) + 1);

  const touchBy = new Map(data.touches.map((t) => [t.staffId, t.n]));
  const staffRows = data.staff
    .map((s) => {
      const mine = leads.filter((l) => l.staffId === s.id);
      return { id: s.id, name: s.user.name, role: ROLE_LABELS[s.role], enquiries: mine.length, joined: mine.filter((l) => l.joined).length, touches: touchBy.get(s.id) ?? 0 };
    })
    .sort((a, b) => b.enquiries - a.enquiries || b.touches - a.touches);
  const unassigned = leads.filter((l) => !l.staffId);

  return {
    total,
    funnel: [
      { key: "enquiries", label: "Enquiries", n: total, step: null as number | null },
      { key: "trial", label: "Booked a trial", n: trial, step: sharePct(trial, total) },
      { key: "came", label: "Came for the trial", n: came, step: sharePct(came, trial) },
      { key: "joined", label: "Joined", n: joined, step: sharePct(joined, total) },
    ],
    joinedPct: sharePct(joined, total),
    averageDaysToJoin: joinDays.length ? Math.round((joinDays.reduce((a, b) => a + b, 0) / joinDays.length) * 10) / 10 : null,
    sources: [...bySource.values()]
      .map((s) => ({ ...s, joinedPct: sharePct(s.joined, s.enquiries), costPerMemberMinor: s.spendMinor !== null && s.joined > 0 ? Math.round(s.spendMinor / s.joined) : null }))
      .sort((a, b) => b.enquiries - a.enquiries),
    lost: [...lost.entries()].map(([reason, n]) => ({ reason, label: LOST_REASON_LABELS[reason], n })).sort((a, b) => b.n - a.n),
    staff: unassigned.length ? [...staffRows, { id: "none", name: "Not assigned", role: "", enquiries: unassigned.length, joined: unassigned.filter((l) => l.joined).length, touches: 0 }] : staffRows,
  };
}
