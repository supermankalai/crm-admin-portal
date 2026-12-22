import { z } from "zod";
import { SHOP_CATEGORIES, SHOP_LIMITS } from "../domain/shop";

/** Forms and API bodies of the gym shop. */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .nullish()
    .transform((v) => (v ? v : null));

const id = z.string().trim().min(1).max(40);

export const shopProductSchema = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters").max(80, "Use at most 80 characters"),
  description: optionalText(500),
  category: z.enum(SHOP_CATEGORIES),
  priceMinor: z.number().int().min(1, "Enter a price").max(10_000_000, "Price is too high"),
  options: z
    .array(z.string().trim().min(1).max(30, "Each option can have at most 30 characters"))
    .max(SHOP_LIMITS.maxOptions, `Use at most ${SHOP_LIMITS.maxOptions} options`)
    .refine((o) => new Set(o.map((x) => x.toLowerCase())).size === o.length, "Options must be different")
    .default([]),
  inStock: z.boolean().default(true),
  isVisible: z.boolean().default(true),
});
export type ShopProductInput = z.infer<typeof shopProductSchema>;

export const shopProductFlagsSchema = z.object({
  productId: id,
  inStock: z.boolean().optional(),
  isVisible: z.boolean().optional(),
});
export type ShopProductFlagsInput = z.infer<typeof shopProductFlagsSchema>;

export const shopCartLineSchema = z.object({
  productId: id,
  option: z.string().trim().max(30).nullable(),
  quantity: z.number().int().min(1).max(SHOP_LIMITS.maxQty),
});
export type ShopCartLine = z.infer<typeof shopCartLineSchema>;

export const shopCartSchema = z.object({
  lines: z.array(shopCartLineSchema).min(1, "Your cart is empty").max(SHOP_LIMITS.maxLines, `Use at most ${SHOP_LIMITS.maxLines} items`),
});

export const placeShopOrderSchema = shopCartSchema.extend({ note: optionalText(SHOP_LIMITS.maxNote) });
export type PlaceShopOrderInput = z.infer<typeof placeShopOrderSchema>;

export const shopOrderIdSchema = z.object({ orderId: id });

export const collectShopOrderSchema = z.object({
  orderId: id,
  method: z.enum(["CASH", "CARD", "TRANSFER"]),
  reference: optionalText(100),
});
export type CollectShopOrderInput = z.infer<typeof collectShopOrderSchema>;

export const cancelShopOrderSchema = z.object({ orderId: id, reason: optionalText(200) });
export type CancelShopOrderInput = z.infer<typeof cancelShopOrderSchema>;
