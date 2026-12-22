import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { mobileOrder } from "@/server/mobile/shop";
import { memberCancelOrder } from "@/server/services/shop/member-orders";

export const POST = mobileRoute(api.memberShopCancelOrder, async ({ auth, params, meta }) => mobileOrder(await memberCancelOrder(auth.member, params.orderId, meta)));
