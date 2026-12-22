import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { checkCart } from "@/server/services/shop/member-orders";

/** Current prices and availability for the cart screen; the app's own numbers are only a preview. */
export const POST = mobileRoute(api.memberShopCheckCart, ({ auth, body }) => checkCart(auth.member, body.lines));
