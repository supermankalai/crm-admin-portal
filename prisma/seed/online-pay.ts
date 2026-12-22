import type { PrismaClient } from "@/generated/prisma/client";
import { addDays } from "@/domain/dates";
import { encryptField } from "@/server/crypto";
import { GYMS } from "./config";
import { at, id } from "./lib";

/**
 * Online plan payments (docs/ONLINE_PAYMENTS.md): each gym looks connected with made-up Razorpay
 * TEST keys (they never reach Razorpay), the switch off, its longest plan ticked "Sell online",
 * and one unpaid purchase, so the screens and the isolation tests have data in every gym. Never
 * real keys.
 */
export async function seedOnlinePay(db: PrismaClient) {
  for (const [g, spec] of GYMS.entries()) {
    const gym = await db.gym.findUniqueOrThrow({ where: { slug: spec.slug }, select: { id: true } });
    const gymId = gym.id;
    const owner = await db.staffMember.findFirstOrThrow({ where: { gymId, role: "OWNER" }, select: { id: true } });
    const enc = (field: string, value: string) => encryptField(value, { gymId, model: "OnlinePaymentSettings", field, recordId: gymId });
    const keyId = `rzp_test_seed${g + 1}example`;
    await db.onlinePaymentSettings.create({
      data: { gymId, enabled: false, keyId, keySecretEnc: enc("keySecret", "seed-not-a-real-secret"), webhookSecretEnc: enc("webhookSecret", "seed-not-a-real-webhook"), testMode: true, updatedById: owner.id },
    });
    const plan = await db.membershipPlan.findFirst({ where: { gymId, deletedAt: null, isActive: true, type: { not: "TRIAL" } }, orderBy: { durationDays: "desc" } });
    if (!plan) continue;
    await db.membershipPlan.update({ where: { id: plan.id }, data: { sellOnline: true } });
    const member = await db.member.findFirstOrThrow({ where: { gymId, deletedAt: null }, orderBy: { memberNumber: "asc" }, select: { id: true } });
    const start = addDays(new Date().toISOString().slice(0, 10), 1);
    await db.onlinePlanPurchase.create({
      data: {
        id: id(), gymId, memberId: member.id, planId: plan.id, planName: plan.name, durationDays: plan.durationDays, classCredits: plan.classCredits, subtotalMinor: plan.priceMinor, taxMinor: 0, totalMinor: plan.priceMinor,
        currency: "INR", startDate: new Date(`${start}T00:00:00Z`), keyId, orderId: `order_seed${g + 1}`, testMode: true, createdAt: at(-2, 10),
      },
    });
  }
}
