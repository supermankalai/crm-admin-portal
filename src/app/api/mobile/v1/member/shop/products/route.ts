import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { mobileProduct } from "@/server/mobile/shop";
import { memberShopCatalog } from "@/server/services/shop/member-orders";

export const GET = mobileRoute(api.memberShopCatalog, async ({ auth }) => {
  const { products } = await memberShopCatalog(auth.member);
  return { products: products.map((p) => mobileProduct(p, auth.member.user.id, auth.member.gym.id)) };
});
