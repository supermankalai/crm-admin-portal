import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { mobileOrder } from "@/server/mobile/shop";
import { collectOrder } from "@/server/services/shop/orders";

/** One transaction: the order is collected, its invoice is created and the payment recorded. */
export const POST = mobileRoute(api.staffShopCollect, async ({ auth, params, body, meta }) => mobileOrder(await collectOrder(auth.staff, { ...body, orderId: params.orderId }, meta)));
