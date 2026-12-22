import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { mobileOrder } from "@/server/mobile/shop";
import { listOrders } from "@/server/services/shop/orders";

export const GET = mobileRoute(api.staffShopOrders, async ({ auth, query }) => {
  const r = await listOrders(auth.staff, { status: query.status, q: query.q, page: query.page });
  return { orders: r.orders.map(mobileOrder), counts: r.counts };
});
