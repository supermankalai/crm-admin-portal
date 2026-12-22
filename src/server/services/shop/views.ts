import "server-only";
import type { ShopOrderStatus } from "@/domain/shop";

export type OrderView = {
  id: string;
  number: number;
  status: ShopOrderStatus;
  note: string | null;
  totalMinor: number;
  currency: string;
  placedAt: Date;
  readyAt: Date | null;
  collectedAt: Date | null;
  cancelledAt: Date | null;
  cancelledBy: "MEMBER" | "STAFF" | null;
  cancelReason: string | null;
  member: { id: string; name: string };
  items: { name: string; option: string | null; unitPriceMinor: number; quantity: number; lineTotalMinor: number }[];
  invoiceId: string | null;
};

export const ORDER_SELECT = {
  id: true, number: true, status: true, note: true, totalMinor: true, currency: true, placedAt: true, readyAt: true,
  collectedAt: true, cancelledAt: true, cancelledBy: true, cancelReason: true, invoiceId: true,
  member: { select: { id: true, firstName: true, lastName: true } },
  items: { select: { name: true, option: true, unitPriceMinor: true, quantity: true, lineTotalMinor: true }, orderBy: { position: "asc" as const } },
} as const;

type OrderRow = Omit<OrderView, "member"> & { member: { id: string; firstName: string; lastName: string } };

export function toOrderView(o: OrderRow): OrderView {
  const { member, ...rest } = o;
  return { ...rest, member: { id: member.id, name: `${member.firstName} ${member.lastName}`.trim() } };
}
