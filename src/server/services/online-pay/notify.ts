import "server-only";
import { formatMoney } from "@/domain/money";
import { dedupeKey, onlinePayAttentionText, onlinePaymentReceivedText, type OnlinePayAttention } from "@/domain/notifications";
import type { Tx } from "@/server/db/context";
import { inAppChannel } from "@/server/notifications";
import { memberUserId } from "../pt/notify";

/**
 * Online payment alerts, written inside the transaction that made the change (so an alert exists
 * only if the change did). The push job sends them on with generic lock-screen text.
 */

type Purchase = { id: string; gymId: string; memberId: string; planName: string; totalMinor: number; currency: string };

export async function notifyMemberPaid(tx: Tx, p: Purchase, startDate: string) {
  const userId = await memberUserId(tx, p.memberId);
  if (!userId) return;
  await inAppChannel.send(tx, [
    { gymId: p.gymId, recipientUserId: userId, type: "ONLINE_PAYMENT_RECEIVED", ...onlinePaymentReceivedText(p.planName, startDate), entityType: "OnlinePlanPurchase", entityId: p.id, dedupeKey: dedupeKey("ONLINE_PAYMENT_RECEIVED", `online:${p.id}`, userId) },
  ]);
}

/** To the people who take payments: owners, managers and the front desk. */
export async function notifyStaff(tx: Tx, p: Purchase, reason: OnlinePayAttention, memberName: string) {
  const staff = await tx.staffMember.findMany({ where: { gymId: p.gymId, status: "ACTIVE", role: { in: ["OWNER", "MANAGER", "FRONT_DESK"] } }, select: { userId: true } });
  const text = onlinePayAttentionText(reason, { member: memberName, plan: p.planName, total: formatMoney(p.totalMinor, p.currency) });
  await inAppChannel.send(
    tx,
    staff.map(({ userId }) => ({
      gymId: p.gymId,
      recipientUserId: userId,
      type: "ONLINE_PAYMENT_ATTENTION" as const,
      ...text,
      entityType: "OnlinePlanPurchase",
      entityId: p.id,
      dedupeKey: dedupeKey("ONLINE_PAYMENT_ATTENTION", `online-${reason}:${p.id}`, userId),
    }))
  );
}
