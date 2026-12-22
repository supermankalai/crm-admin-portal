import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { mobileOrder } from "@/server/mobile/shop";
import { staffCancelOrder } from "@/server/services/shop/orders";

export const POST = mobileRoute(api.staffShopCancel, async ({ auth, params, body, meta }) => mobileOrder(await staffCancelOrder(auth.staff, { ...body, orderId: params.orderId }, meta)));
