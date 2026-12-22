import "server-only";
import type { MemberProductView } from "@/server/services/shop/member-orders";
import type { ProductView } from "@/server/services/shop/products";
import type { OrderView } from "@/server/services/shop/views";
import { signedFilePath } from "./files";

/** Shop views → mobile API shapes: ISO dates, and signed photo links for the caller. */

const iso = (d: Date | null) => d?.toISOString() ?? null;

export function mobileOrder(o: OrderView) {
  const { invoiceId: _invoiceId, ...rest } = o;
  return { ...rest, placedAt: o.placedAt.toISOString(), readyAt: iso(o.readyAt), collectedAt: iso(o.collectedAt), cancelledAt: iso(o.cancelledAt), cancelledBy: o.cancelledBy };
}

export function mobileProduct<P extends MemberProductView | ProductView>(p: P, userId: string, gymId: string) {
  const { photoId, ...rest } = p;
  return { ...rest, photoUrl: photoId ? signedFilePath(photoId, userId, gymId) : null };
}
