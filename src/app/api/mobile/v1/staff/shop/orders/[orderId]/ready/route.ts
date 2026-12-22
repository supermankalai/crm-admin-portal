import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { mobileOrder } from "@/server/mobile/shop";
import { markReady } from "@/server/services/shop/orders";

export const POST = mobileRoute(api.staffShopReady, async ({ auth, params, meta }) => mobileOrder(await markReady(auth.staff, params.orderId, meta)));
