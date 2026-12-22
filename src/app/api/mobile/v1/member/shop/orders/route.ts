import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { mobileOrder } from "@/server/mobile/shop";
import { memberOrders, placeOrder } from "@/server/services/shop/member-orders";

export const GET = mobileRoute(api.memberShopOrders, async ({ auth, query }) => ({ orders: (await memberOrders(auth.member, query.page)).map(mobileOrder) }));

/** Prices, names and totals come from the server; the order keeps its own copy. */
export const POST = mobileRoute(api.memberShopPlaceOrder, async ({ auth, body, meta }) => mobileOrder(await placeOrder(auth.member, body, meta)));
