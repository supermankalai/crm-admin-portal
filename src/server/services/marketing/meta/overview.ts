import "server-only";
import { addDays, fromDateString, localDate } from "@/domain/dates";
import { assertCan, hasPermission, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { assertMarketing } from "../shared";

/**
 * What the Meta ads cost and what they brought in, for the marketing overview
 * (docs/MARKETING_META.md D7). Test leads never count. Money needs dashboard.financials.
 */

const DAY = 86_400_000;
const MAX_CAMPAIGNS = 50;

export type MetaCampaignRow = {
  campaignId: string;
  name: string;
  spendMinor: number | null;
  leads: number;
  trialVisits: number;
  joined: number;
  costPerJoinMinor: number | null;
  revenueMinor: number | null;
};

export type MetaOverview = {
  connected: boolean;
  /** The ad account's currency (spend is in it). */
  currency: string | null;
  /** Spend is billed in a different currency from the gym's prices: ratios across them are meaningless. */
  currencyDiffers: boolean;
  spendMinor: number | null;
  costPerLeadMinor: number | null;
  costPerJoinMinor: number | null;
  revenueOverSpend: number | null;
  funnel: { leads: number; contacted: number; trialVisits: number; joined: number };
  campaigns: MetaCampaignRow[];
};

const per = (total: number, count: number) => (count > 0 ? Math.round(total / count) : null);

export async function metaOverview(ctx: TenantContext, opts: { days: number }, now = new Date()): Promise<MetaOverview> {
  assertCan(ctx, "leads.view");
  assertMarketing(ctx);
  const money = hasPermission(ctx, "dashboard.financials");
  const since = new Date(now.getTime() - opts.days * DAY);
  const firstDay = fromDateString(addDays(localDate(now, ctx.gym.timezone), -(opts.days - 1)));

  return inTenant(ctx, async (tx) => {
    // One transaction = one connection: queries run one after another.
    const conn = await tx.metaConnection.findUnique({ where: { gymId: ctx.gym.id }, select: { status: true, adAccountCurrency: true } });
    const metaLead = { metaLeadId: { not: null }, metaTest: false } as const;
    const leads = await tx.lead.findMany({
      where: { ...metaLead, OR: [{ createdAt: { gte: since } }, { trialVisitedAt: { gte: since } }, { stage: "JOINED", joinedAt: { gte: since } }] },
      select: { metaCampaignId: true, metaCampaignName: true, stage: true, createdAt: true, trialVisitedAt: true, joinedAt: true, joinedAmountMinor: true },
      take: 20_000,
    });
    const spend = await tx.metaAdSpendDaily.groupBy({ by: ["campaignId", "campaignName", "currency"], where: { date: { gte: firstDay } }, _sum: { spendMinor: true } });

    const currency = conn?.adAccountCurrency ?? spend[0]?.currency ?? null;
    const currencyDiffers = !!currency && currency !== ctx.gym.currency;

    type Row = { campaignId: string; name: string; spend: number; leads: number; trialVisits: number; joined: number; revenue: number };
    const rows = new Map<string, Row>();
    const row = (id: string | null, name: string | null) => {
      const key = id || "";
      let r = rows.get(key);
      if (!r) rows.set(key, (r = { campaignId: key, name: name || (key ? `Campaign ${key}` : "Unknown campaign"), spend: 0, leads: 0, trialVisits: 0, joined: 0, revenue: 0 }));
      return r;
    };
    for (const s of spend) row(s.campaignId, s.campaignName).spend += s._sum.spendMinor ?? 0;

    const funnel = { leads: 0, contacted: 0, trialVisits: 0, joined: 0 };
    let revenue = 0;
    for (const l of leads) {
      const r = row(l.metaCampaignId, l.metaCampaignName);
      if (l.createdAt >= since) {
        funnel.leads++;
        r.leads++;
        if (l.stage !== "NEW") funnel.contacted++;
      }
      if (l.trialVisitedAt && l.trialVisitedAt >= since) {
        funnel.trialVisits++;
        r.trialVisits++;
      }
      if (l.stage === "JOINED" && l.joinedAt && l.joinedAt >= since) {
        funnel.joined++;
        r.joined++;
        r.revenue += l.joinedAmountMinor ?? 0;
        revenue += l.joinedAmountMinor ?? 0;
      }
    }

    const totalSpend = [...rows.values()].reduce((s, r) => s + r.spend, 0);
    const campaigns = [...rows.values()]
      .filter((r) => r.spend > 0 || r.leads > 0 || r.trialVisits > 0 || r.joined > 0)
      .sort((a, b) => b.spend - a.spend || b.leads - a.leads || a.name.localeCompare(b.name))
      .slice(0, MAX_CAMPAIGNS)
      .map((r) => ({
        campaignId: r.campaignId,
        name: r.name,
        spendMinor: money ? r.spend : null,
        leads: r.leads,
        trialVisits: r.trialVisits,
        joined: r.joined,
        costPerJoinMinor: money ? per(r.spend, r.joined) : null,
        revenueMinor: money ? r.revenue : null,
      }));

    return {
      connected: conn !== null && conn.status !== "DISCONNECTED",
      currency,
      currencyDiffers,
      spendMinor: money ? totalSpend : null,
      costPerLeadMinor: money ? per(totalSpend, funnel.leads) : null,
      costPerJoinMinor: money ? per(totalSpend, funnel.joined) : null,
      revenueOverSpend: money && !currencyDiffers && totalSpend > 0 ? revenue / totalSpend : null,
      funnel,
      campaigns,
    };
  });
}
