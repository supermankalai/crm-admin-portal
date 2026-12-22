"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { cancelShopOrderSchema, collectShopOrderSchema, shopOrderIdSchema, shopProductFlagsSchema, shopProductSchema } from "@/lib/validation/shop";
import { gymAction, type ActionResult } from "@/server/actions/gym-action";
import { getRequestMeta } from "@/server/security/request-meta";
import { collectOrder, markReady, staffCancelOrder } from "@/server/services/shop/orders";
import { archiveProduct, removeProductPhoto, saveProduct, setProductFlags, setProductPhoto } from "@/server/services/shop/products";

const refresh = (slug: string) => revalidatePath(`/g/${slug}/shop`, "layout");

// ── Products (owners and managers) ──

export const saveProductAction = gymAction(
  { permission: "shop.manage", schema: shopProductSchema.extend({ productId: z.string().min(1).max(40).optional() }), write: true },
  async (ctx, { productId, ...input }) => {
    const r = await saveProduct(ctx, { ...input, id: productId }, await getRequestMeta());
    refresh(ctx.gym.slug);
    return r;
  },
);

export const setProductFlagsAction = gymAction({ permission: "shop.manage", schema: shopProductFlagsSchema, write: true }, async (ctx, input) => {
  await setProductFlags(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { saved: true };
});

const productIdSchema = z.object({ productId: z.string().min(1).max(40) });

export const archiveProductAction = gymAction({ permission: "shop.manage", schema: productIdSchema, write: true }, async (ctx, { productId }) => {
  await archiveProduct(ctx, productId, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { archived: true };
});

export const removeProductPhotoAction = gymAction({ permission: "shop.manage", schema: productIdSchema, write: true }, async (ctx, { productId }) => {
  await removeProductPhoto(ctx, productId, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { removed: true };
});

const uploadPhoto = gymAction(
  { permission: "shop.manage", schema: productIdSchema.extend({ file: z.instanceof(File, { message: "Choose an image to upload" }) }), write: true },
  async (ctx, { productId, file }) => {
    const r = await setProductPhoto(ctx, productId, Buffer.from(await file.arrayBuffer()), await getRequestMeta());
    refresh(ctx.gym.slug);
    return r;
  },
);

export async function uploadProductPhotoAction(gymSlug: string, formData: FormData): Promise<ActionResult<{ photoId: string }>> {
  return uploadPhoto(gymSlug, { productId: formData.get("productId"), file: formData.get("file") });
}

// ── Orders (owners, managers, front desk) ──

export const markReadyAction = gymAction({ permission: "shop.orders", schema: shopOrderIdSchema, write: true }, async (ctx, { orderId }) => {
  await markReady(ctx, orderId, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { ready: true };
});

export const collectOrderAction = gymAction({ permission: "shop.orders", schema: collectShopOrderSchema, write: true }, async (ctx, input) => {
  await collectOrder(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { collected: true };
});

export const cancelOrderAction = gymAction({ permission: "shop.orders", schema: cancelShopOrderSchema, write: true }, async (ctx, input) => {
  await staffCancelOrder(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { cancelled: true };
});
