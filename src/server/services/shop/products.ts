import "server-only";
import type { ShopCategory } from "@/domain/shop";
import type { ShopProductFlagsInput, ShopProductInput } from "@/lib/validation/shop";
import { recordAudit } from "@/server/audit/tenant-audit";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { getStorage, inspectImage, storageKey } from "@/server/storage";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { assertShop } from "./shared";

export type ProductView = {
  id: string;
  name: string;
  description: string | null;
  category: ShopCategory;
  priceMinor: number;
  currency: string;
  options: string[];
  photoId: string | null;
  inStock: boolean;
  isVisible: boolean;
  sortOrder: number;
  archived: boolean;
};

export const PRODUCT_SELECT = {
  id: true, name: true, description: true, category: true, priceMinor: true, currency: true, options: true,
  photoId: true, inStock: true, isVisible: true, sortOrder: true, deletedAt: true,
} as const;

export function toProductView(p: { deletedAt: Date | null; options: string[] | null } & Omit<ProductView, "archived" | "options">): ProductView {
  const { deletedAt, ...rest } = p;
  return { ...rest, options: p.options ?? [], archived: deletedAt !== null };
}

/** Staff list of products, in shop order. */
export async function listProducts(ctx: TenantContext, opts: { includeArchived?: boolean } = {}): Promise<ProductView[]> {
  assertShop(ctx);
  assertCan(ctx, "shop.orders");
  const rows = await inTenant(ctx, (tx) =>
    tx.shopProduct.findMany({
      where: opts.includeArchived ? {} : { deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: PRODUCT_SELECT,
    }),
  );
  return rows.map(toProductView);
}

function assertManage(ctx: TenantContext) {
  assertShop(ctx);
  assertCan(ctx, "shop.manage");
  assertWritable(ctx);
}

/** Add a product, or edit one when `id` is given. */
export async function saveProduct(ctx: TenantContext, input: ShopProductInput & { id?: string }, meta: RequestMeta): Promise<{ id: string }> {
  assertManage(ctx);
  const data = {
    name: input.name,
    description: input.description ?? null,
    category: input.category,
    priceMinor: input.priceMinor,
    options: input.options,
    inStock: input.inStock,
    isVisible: input.isVisible,
  };
  return inTenant(ctx, async (tx) => {
    let id = input.id;
    if (id) {
      const updated = await tx.shopProduct.updateMany({ where: { id, deletedAt: null }, data });
      if (!updated.count) throw new NotFoundError("Product not found.");
    } else {
      const last = await tx.shopProduct.aggregate({ _max: { sortOrder: true } });
      id = (await tx.shopProduct.create({ data: { ...data, gymId: ctx.gym.id, currency: ctx.gym.currency, sortOrder: (last._max.sortOrder ?? -1) + 1 }, select: { id: true } })).id;
    }
    await recordAudit(tx, ctx, { action: "shop_product.save", entityType: "ShopProduct", entityId: id, changes: { ...data, created: !input.id } }, meta);
    return { id };
  });
}

/** Switch "in stock" and/or "visible to members". */
export async function setProductFlags(ctx: TenantContext, input: ShopProductFlagsInput, meta: RequestMeta): Promise<void> {
  assertManage(ctx);
  const data = { ...(input.inStock === undefined ? {} : { inStock: input.inStock }), ...(input.isVisible === undefined ? {} : { isVisible: input.isVisible }) };
  await inTenant(ctx, async (tx) => {
    const updated = await tx.shopProduct.updateMany({ where: { id: input.productId, deletedAt: null }, data });
    if (!updated.count) throw new NotFoundError("Product not found.");
    await recordAudit(tx, ctx, { action: "shop_product.flags", entityType: "ShopProduct", entityId: input.productId, changes: data }, meta);
  });
}

/** Remove a product from the shop. Past orders keep their own copy of its name and price. */
export async function archiveProduct(ctx: TenantContext, productId: string, meta: RequestMeta): Promise<void> {
  assertManage(ctx);
  await inTenant(ctx, async (tx) => {
    const updated = await tx.shopProduct.updateMany({ where: { id: productId, deletedAt: null }, data: { deletedAt: new Date() } });
    if (!updated.count) throw new NotFoundError("Product not found.");
    await recordAudit(tx, ctx, { action: "shop_product.archive", entityType: "ShopProduct", entityId: productId }, meta);
  });
}

/** Replace a product's photo. The file type is detected from its bytes; max 2 MB. */
export async function setProductPhoto(ctx: TenantContext, productId: string, bytes: Buffer, meta: RequestMeta): Promise<{ photoId: string }> {
  assertManage(ctx);
  if (!ctx.staffId) throw new ForbiddenError();
  const staffId = ctx.staffId;
  // Not this gym's product: "not found" before anything about the file.
  const exists = await inTenant(ctx, (tx) => tx.shopProduct.count({ where: { id: productId, deletedAt: null } }));
  if (!exists) throw new NotFoundError("Product not found.");
  const image = inspectImage(bytes);
  const key = storageKey(ctx.gym.id, "product-photo", image.ext);
  const storage = getStorage();
  await storage.put(key, bytes);
  try {
    const { photoId, oldKey } = await inTenant(ctx, async (tx) => {
      const product = await tx.shopProduct.findFirst({ where: { id: productId, deletedAt: null }, select: { photo: { select: { id: true, storageKey: true } } } });
      if (!product) throw new NotFoundError("Product not found.");
      const asset = await tx.fileAsset.create({
        data: { gymId: ctx.gym.id, kind: "PRODUCT_PHOTO", storageKey: key, mimeType: image.mimeType, sizeBytes: bytes.length, sha256: image.sha256, uploadedById: staffId },
        select: { id: true },
      });
      await tx.shopProduct.update({ where: { id: productId }, data: { photoId: asset.id }, select: { id: true } });
      if (product.photo) await tx.fileAsset.delete({ where: { id: product.photo.id }, select: { id: true } });
      await recordAudit(tx, ctx, { action: "shop_product.photo", entityType: "ShopProduct", entityId: productId, changes: { fileId: asset.id, bytes: bytes.length } }, meta);
      return { photoId: asset.id, oldKey: product.photo?.storageKey ?? null };
    });
    if (oldKey) await storage.remove(oldKey);
    return { photoId };
  } catch (error) {
    await storage.remove(key); // don't leave orphaned files behind
    throw error;
  }
}

export async function removeProductPhoto(ctx: TenantContext, productId: string, meta: RequestMeta): Promise<void> {
  assertManage(ctx);
  const oldKey = await inTenant(ctx, async (tx) => {
    const product = await tx.shopProduct.findFirst({ where: { id: productId, deletedAt: null }, select: { photo: { select: { id: true, storageKey: true } } } });
    if (!product) throw new NotFoundError("Product not found.");
    if (!product.photo) return null;
    await tx.shopProduct.update({ where: { id: productId }, data: { photoId: null }, select: { id: true } });
    await tx.fileAsset.delete({ where: { id: product.photo.id }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "shop_product.photo", entityType: "ShopProduct", entityId: productId, changes: { fileId: null } }, meta);
    return product.photo.storageKey;
  });
  if (oldKey) await getStorage().remove(oldKey);
}
