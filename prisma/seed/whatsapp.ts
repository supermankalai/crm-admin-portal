import type { PrismaClient } from "@/generated/prisma/client";
import { renderBody, templateName, WA_DEFAULT_BODY, WA_KINDS } from "@/domain/whatsapp";
import { encryptField } from "@/server/crypto";
import { GYMS } from "./config";
import { at, id } from "./lib";

/**
 * WhatsApp automatic messages (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md): each
 * gym looks connected to a WhatsApp number with the four default messages approved (welcome and
 * payment switched on), a few messages sent to agreeing members, a processed webhook event and two
 * weeks of usage, so the WhatsApp screens and the isolation tests have data in every gym. No token:
 * nothing ever calls Meta.
 */
export async function seedWhatsApp(db: PrismaClient) {
  for (const [g, spec] of GYMS.entries()) {
    const gym = await db.gym.findUniqueOrThrow({ where: { slug: spec.slug }, select: { id: true, name: true } });
    const gymId = gym.id;
    const owner = await db.staffMember.findFirstOrThrow({ where: { gymId, role: "OWNER" }, select: { id: true } });
    const n = String(g + 1);

    await db.whatsAppConnection.create({
      data: {
        gymId, status: "CONNECTED", businessId: `81000${n}`, wabaId: `82000${n}`, phoneNumberId: `83000${n}`,
        displayPhone: `+91 90000 0000${n}`, verifiedName: gym.name, quality: "GREEN", nameStatus: "APPROVED", limitTier: "TIER_1K",
        currency: "INR", connectedById: owner.id, connectedAt: at(-30, 11), lastHealthAt: at(0, 0), lastTemplatePollAt: at(0, 0), lastUsageSyncAt: at(0, 2, 5),
      },
    });
    await db.whatsAppTemplate.createMany({
      data: WA_KINDS.map((kind) => ({
        gymId, kind, enabled: kind === "WELCOME" || kind === "PAYMENT", liveName: templateName(kind, 1), liveId: `84000${n}${WA_KINDS.indexOf(kind)}`,
        liveBody: WA_DEFAULT_BODY[kind], liveCategory: "UTILITY", liveVersion: 1, submittedAt: at(-30, 11),
      })),
    });

    // The three earliest members agreed; each got a welcome, read, delivered or never sent.
    const members = await db.member.findMany({
      where: { gymId, deletedAt: null, prospect: false },
      orderBy: { memberNumber: "asc" },
      take: 3,
      select: { id: true, firstName: true },
    });
    const statuses = ["READ", "DELIVERED", "FAILED"] as const;
    for (const [i, m] of members.entries()) {
      await db.member.update({ where: { id: m.id }, data: { whatsappOptIn: true, whatsappOptInAt: at(-30, 12), whatsappOptInById: owner.id, whatsappOptInSource: "STAFF" } });
      const messageId = id();
      const c = (field: string) => ({ gymId, model: "WhatsAppMessage", field, recordId: messageId });
      const values = { name: m.firstName, gym: gym.name };
      const status = statuses[i];
      const sentAt = status === "FAILED" ? null : at(-29 + i, 9);
      await db.whatsAppMessage.create({
        data: {
          id: messageId, gymId, memberId: m.id, kind: "WELCOME", dedupeKey: `welcome:${m.id}`, templateName: templateName("WELCOME", 1),
          paramsEnc: encryptField(JSON.stringify(values), c("params")), bodyEnc: encryptField(renderBody(WA_DEFAULT_BODY.WELCOME, values), c("body")),
          status, statusReason: status === "FAILED" ? "meta" : null,
          errorCode: status === "FAILED" ? 131026 : null, waMessageId: sentAt ? `wamid.seed${n}${i}` : null, attempts: 1,
          nextTryAt: at(-29 + i, 9), notAfter: at(-27 + i, 9), sentAt,
          deliveredAt: status === "READ" || status === "DELIVERED" ? at(-29 + i, 9, 1) : null, readAt: status === "READ" ? at(-29 + i, 10) : null,
          createdAt: at(-29 + i, 9),
        },
      });
    }

    await db.whatsAppWebhookEvent.create({
      data: { gymId, field: "messages", payload: { statuses: [{ id: `wamid.seed${n}0`, status: "read" }] }, status: "DONE", attempts: 1, receivedAt: at(-29, 10) },
    });

    // Two weeks of Meta's daily figures (utility messages, approximate cost in paise).
    await db.whatsAppUsageDaily.createMany({
      data: Array.from({ length: 14 }, (_, k) => ({
        gymId, date: new Date(`${at(-(k + 1), 12).toISOString().slice(0, 10)}T00:00:00Z`), category: "UTILITY", volume: 3 + (k % 4), costMinor: (3 + (k % 4)) * 13, currency: "INR",
      })),
    });
  }
}
