import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { archiveProduct, saveProduct, setProductFlags } from "@/server/services/shop/products";

export const PUT = mobileRoute(api.staffShopUpdateProduct, ({ auth, params, body, meta }) => saveProduct(auth.staff, { ...body, id: params.productId }, meta));

export const PATCH = mobileRoute(api.staffShopProductFlags, async ({ auth, params, body, meta }) => {
  await setProductFlags(auth.staff, { ...body, productId: params.productId }, meta);
  return { ok: true as const };
});

export const DELETE = mobileRoute(api.staffShopArchiveProduct, async ({ auth, params, meta }) => {
  await archiveProduct(auth.staff, params.productId, meta);
  return { ok: true as const };
});
