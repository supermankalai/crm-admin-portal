import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { setProductPhoto } from "@/server/services/shop/products";

/** The file type is checked from its bytes (JPEG, PNG or WebP, max 2 MB). */
export const POST = mobileRoute(api.staffShopProductPhoto, ({ auth, params, file, meta }) => setProductPhoto(auth.staff, params.productId, file, meta));
