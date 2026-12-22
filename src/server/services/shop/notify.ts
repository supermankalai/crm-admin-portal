import "server-only";
import { dedupeKey, shopOrderCancelledText, shopOrderReadyText } from "@/domain/notifications";
import type { Tx } from "@/server/db/context";
import { inAppChannel } from "@/server/notifications";
import { memberUserId } from "../pt/notify";

/**
 * Shop alerts to the member: in the inbox inside the current transaction (so an alert exists only
 * if the change did); the push job sends them on with generic lock-screen text.
 */
type Order = { id: string; number: number; member: { id: string }; cancelReason: string | null };

async function send(tx: Tx, gymId: string, order: Order, type: "SHOP_ORDER_READY" | "SHOP_ORDER_CANCELLED", text: { title: string; body: string }) {
  const userId = await memberUserId(tx, order.member.id);
  if (!userId) return;
  await inAppChannel.send(tx, [{ gymId, recipientUserId: userId, type, ...text, entityType: "ShopOrder", entityId: order.id, dedupeKey: dedupeKey(type, `shop:${order.id}`, userId) }]);
}

export function notifyOrderReady(tx: Tx, gymId: string, order: Order) {
  return send(tx, gymId, order, "SHOP_ORDER_READY", shopOrderReadyText(order.number));
}

export function notifyOrderCancelled(tx: Tx, gymId: string, order: Order) {
  return send(tx, gymId, order, "SHOP_ORDER_CANCELLED", shopOrderCancelledText(order.number, order.cancelReason));
}
