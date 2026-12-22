import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { mobileOrder } from "@/server/mobile/shop";
import { memberOrder } from "@/server/services/shop/member-orders";

export const GET = mobileRoute(api.memberShopOrder, async ({ auth, params }) => mobileOrder(await memberOrder(auth.member, params.orderId)));
