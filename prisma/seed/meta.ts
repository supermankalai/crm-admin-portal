import type { PrismaClient } from "@/generated/prisma/client";
import { encryptJson } from "@/server/crypto";
import { GYMS } from "./config";
import { at, id } from "./lib";

/**
 * Meta lead ads (docs/MARKETING_META.md): each gym looks connected to a Facebook Page, with one
 * lead-ad lead whose stages were sent, a week of ad spend, and an expired connect choice, so the
 * Meta screens and the isolation tests have data in every gym. No tokens: nothing ever calls Meta.
 */
export async function seedMeta(db: PrismaClient) {
  for (const [g, spec] of GYMS.entries()) {
    const gym = await db.gym.findUniqueOrThrow({ where: { slug: spec.slug }, select: { id: true, name: true } });
    const gymId = gym.id;
    const owner = await db.staffMember.findFirstOrThrow({ where: { gymId, role: "OWNER" }, select: { id: true, userId: true } });
    const n = String(g + 1);

    const conn = await db.metaConnection.create({
      data: {
        gymId, status: "CONNECTED", pageId: `90000000000${n}`, pageName: `${gym.name} (Facebook)`, connectedById: owner.id,
        adAccountId: `act_80000${n}`, adAccountName: `${gym.name} ads`, adAccountCurrency: "INR", datasetId: `70000${n}`, datasetName: `${gym.name} dataset`,
        connectedAt: at(-20, 10), lastLeadAt: at(-3, 9), lastPollAt: at(0, 0), lastSpendSyncAt: at(0, 2, 5),
      },
    });
    const formId = `60000${n}1`;
    await db.metaLeadForm.create({ data: { gymId, id: formId, connectionId: conn.id, name: "New Year offer — free trial", status: "ACTIVE", newestLeadAt: at(-3, 9) } });

    // The seeded Facebook enquiry came from a lead ad.
    const lead = await db.lead.findFirstOrThrow({ where: { gymId, source: "FACEBOOK" }, select: { id: true, createdAt: true } });
    const metaLeadId = `50000${n}000000001`;
    await db.lead.update({
      where: { id: lead.id },
      data: { createdVia: "META", metaLeadId, metaFormId: formId, metaAdId: `40000${n}1`, metaAdsetId: `30000${n}1`, metaCampaignId: `20000${n}1`, metaCampaignName: "New Year offer", metaPlatform: "fb" },
    });
    await db.metaWebhookEvent.create({ data: { gymId, leadgenId: metaLeadId, pageId: conn.pageId, formId, status: "DONE", attempts: 1, leadId: lead.id, receivedAt: lead.createdAt, metaCreatedAt: lead.createdAt } });
    await db.metaConversionEvent.createMany({
      data: [
        { id: id(), gymId, leadId: lead.id, metaLeadId, eventName: "lead", eventTime: lead.createdAt, status: "SENT", attempts: 1, sentAt: lead.createdAt },
        { id: id(), gymId, leadId: lead.id, metaLeadId, eventName: "contacted", eventTime: at(-3, 16), status: "SENT", attempts: 1, sentAt: at(-3, 16, 1) },
      ],
      skipDuplicates: true,
    });

    // A week of spend on two ads of one campaign.
    const spend = [];
    for (let d = 1; d <= 7; d++) {
      for (const [a, perDay] of [[1, 90000], [2, 60000]] as const) {
        spend.push({
          gymId, date: new Date(`${at(-d, 12).toISOString().slice(0, 10)}T00:00:00Z`), adId: `40000${n}${a}`, adName: a === 1 ? "Reel — transformation" : "Carousel — plans",
          adsetId: `30000${n}1`, adsetName: "Women & men 22-40, 5 km", campaignId: `20000${n}1`, campaignName: "New Year offer",
          spendMinor: perDay + d * 1000, currency: "INR", impressions: 4000 + d * 100, clicks: 60 + d, metaLeads: a === 1 ? 2 : 1,
        });
      }
    }
    await db.metaAdSpendDaily.createMany({ data: spend, skipDuplicates: true });

    // An abandoned connect choice (expired; never shown).
    const dataEnc = encryptJson({ token: "", pages: [], adAccounts: [], datasets: [] }, { gymId, model: "MetaConnectPending", field: "data", recordId: owner.userId });
    await db.metaConnectPending.create({ data: { gymId, userId: owner.userId, dataEnc, expiresAt: at(-1, 10) } });
  }
}
