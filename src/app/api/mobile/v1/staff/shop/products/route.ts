import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { mobileProduct } from "@/server/mobile/shop";
import { listProducts, saveProduct } from "@/server/services/shop/products";

export const GET = mobileRoute(api.staffShopProducts, async ({ auth }) => ({
  products: (await listProducts(auth.staff)).map((p) => mobileProduct(p, auth.staff.user.id, auth.staff.gym.id)),
}));

export const POST = mobileRoute(api.staffShopSaveProduct, ({ auth, body, meta }) => saveProduct(auth.staff, body, meta));
