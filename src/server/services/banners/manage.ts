import "server-only";
import { BANNER_LIMITS, defaultButtonText } from "@/domain/banners";
import { fromDateString } from "@/domain/dates";
import { homeBannerSchema, type HomeBannerInput } from "@/lib/validation/banners";
import { recordAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { todayFor } from "@/server/services/members/shared";
import { shopAvailable } from "@/server/services/shop/shared";
import { getStorage, inspectImage, storageKey } from "@/server/storage";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";

export const CAP_MESSAGE = `You can have up to ${BANNER_LIMITS.maxActive} banners on at once. Turn one off first.`;

function assertManage(ctx: TenantContext) {
  assertCan(ctx, "banners.manage");
  assertWritable(ctx);
}

/**
 * Refuses when switching this banner on would make more than 5 count toward the cap
 * (on, not deleted, not ended; scheduled ones count). Locks the gym's banner rows first
 * so two staff switching banners on at the same moment can't both get through.
 */
async function assertUnderCap(tx: Tx, ctx: TenantContext, exceptId: string | null) {
  await tx.$queryRaw`SELECT id FROM "HomeBanner" WHERE "gymId" = ${ctx.gym.id} AND "deletedAt" IS NULL FOR UPDATE`;
  const today = fromDateString(todayFor(ctx));
  const others = await tx.homeBanner.count({
    where: {
      deletedAt: null,
      isActive: true,
      OR: [{ endsOn: null }, { endsOn: { gte: today } }],
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
  });
  if (others >= BANNER_LIMITS.maxActive) throw new ValidationError(CAP_MESSAGE);
}

function countsNow(ctx: TenantContext, isActive: boolean, endsOn: string | Date | null): boolean {
  if (!isActive) return false;
  if (!endsOn) return true;
  const end = typeof endsOn === "string" ? endsOn : endsOn.toISOString().slice(0, 10);
  return end >= todayFor(ctx);
}

/** The product or announcement must be this gym's and something members can open. */
async function assertTarget(tx: Tx, ctx: TenantContext, input: HomeBannerInput) {
  if (input.action === "PRODUCT" || input.action === "SHOP") {
    if (!shopAvailable(ctx)) throw new ValidationError("The gym shop isn't in your plan.", { action: ["The gym shop isn't in your plan."] });
  }
  if (input.action === "PRODUCT") {
    const ok = await tx.shopProduct.count({ where: { id: input.productId!, deletedAt: null } });
    if (!ok) throw new ValidationError("Choose a product from your shop.", { productId: ["Choose a product from your shop."] });
  }
  if (input.action === "ANNOUNCEMENT") {
    const ok = await tx.announcement.count({ where: { id: input.announcementId!, audience: { in: ["EVERYONE", "MEMBERS"] } } });
    if (!ok) throw new ValidationError("Choose an announcement members can see.", { announcementId: ["Choose an announcement members can see."] });
  }
}

/** Add a banner, or edit one when `bannerId` is given. */
export async function saveBanner(ctx: TenantContext, raw: HomeBannerInput, meta: RequestMeta, bannerId?: string): Promise<{ id: string }> {
  assertManage(ctx);
  if (!ctx.staffId) throw new ForbiddenError();
  const staffId = ctx.staffId;
  const parsed = homeBannerSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) (fieldErrors[String(issue.path[0] ?? "form")] ??= []).push(issue.message);
    throw new ValidationError("Check the banner details.", fieldErrors);
  }
  const input = parsed.data;
  const designed = input.kind === "DESIGNED";
  const data = {
    kind: input.kind,
    theme: designed ? input.theme : null,
    label: designed ? input.label : null,
    title: designed ? input.title : null,
    subtitle: designed ? input.subtitle : null,
    altText: designed ? null : input.altText,
    action: input.action,
    productId: input.action === "PRODUCT" ? input.productId : null,
    announcementId: input.action === "ANNOUNCEMENT" ? input.announcementId : null,
    buttonText: input.action === "NONE" ? null : (input.buttonText ?? defaultButtonText(input.action)),
    startsOn: input.startsOn ? fromDateString(input.startsOn) : null,
    endsOn: input.endsOn ? fromDateString(input.endsOn) : null,
  };
  const { id, oldKey } = await inTenant(ctx, async (tx) => {
    let oldKey: string | null = null;
    let id = bannerId;
    const existing = id ? await tx.homeBanner.findFirst({ where: { id, deletedAt: null }, select: { isActive: true, image: { select: { id: true, storageKey: true } } } }) : null;
    if (id && !existing) throw new NotFoundError("Banner not found.");
    await assertTarget(tx, ctx, input);
    // Only the on/off switch changes isActive once a banner exists: a form opened earlier can't undo it.
    const isActive = existing ? existing.isActive : input.isActive;
    if (countsNow(ctx, isActive, input.endsOn)) await assertUnderCap(tx, ctx, id ?? null);
    if (id) {
      // A designed banner has no picture: drop the old one when switching kinds.
      const dropImage = designed && existing?.image;
      await tx.homeBanner.update({ where: { id }, data: { ...data, ...(dropImage ? { imageFileId: null } : {}) }, select: { id: true } });
      if (dropImage && existing?.image) {
        await tx.fileAsset.delete({ where: { id: existing.image.id }, select: { id: true } });
        oldKey = existing.image.storageKey;
      }
    } else {
      const last = await tx.homeBanner.aggregate({ where: { deletedAt: null }, _max: { sortOrder: true } });
      id = (await tx.homeBanner.create({ data: { ...data, isActive, gymId: ctx.gym.id, createdById: staffId, sortOrder: (last._max.sortOrder ?? -1) + 1 }, select: { id: true } })).id;
    }
    await recordAudit(tx, ctx, { action: "home_banner.save", entityType: "HomeBanner", entityId: id, changes: { fields: Object.keys(data), created: !bannerId } }, meta);
    return { id, oldKey };
  });
  if (oldKey) await getStorage().remove(oldKey);
  return { id };
}

/** Switch a banner on or off. Switching on respects the 5-at-once limit. */
export async function setBannerActive(ctx: TenantContext, bannerId: string, isActive: boolean, meta: RequestMeta): Promise<void> {
  assertManage(ctx);
  await inTenant(ctx, async (tx) => {
    const banner = await tx.homeBanner.findFirst({ where: { id: bannerId, deletedAt: null }, select: { endsOn: true } });
    if (!banner) throw new NotFoundError("Banner not found.");
    if (countsNow(ctx, isActive, banner.endsOn)) await assertUnderCap(tx, ctx, bannerId);
    await tx.homeBanner.update({ where: { id: bannerId }, data: { isActive }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "home_banner.active", entityType: "HomeBanner", entityId: bannerId, changes: { isActive } }, meta);
  });
}

/** Move a banner one place up or down in the home screen order. */
export async function moveBanner(ctx: TenantContext, bannerId: string, direction: "up" | "down", meta: RequestMeta): Promise<void> {
  assertManage(ctx);
  await inTenant(ctx, async (tx) => {
    const rows = await tx.homeBanner.findMany({ where: { deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, sortOrder: true } });
    const i = rows.findIndex((r) => r.id === bannerId);
    if (i < 0) throw new NotFoundError("Banner not found.");
    const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= rows.length) return;
    [rows[i], rows[j]] = [rows[j], rows[i]];
    // Renumber so ties left by older data can't make a swap a no-op.
    for (const [index, row] of rows.entries()) {
      if (row.sortOrder !== index) await tx.homeBanner.update({ where: { id: row.id }, data: { sortOrder: index }, select: { id: true } });
    }
    await recordAudit(tx, ctx, { action: "home_banner.move", entityType: "HomeBanner", entityId: bannerId, changes: { direction } }, meta);
  });
}

/** Take a banner down for good. Its picture is deleted with it. */
export async function deleteBanner(ctx: TenantContext, bannerId: string, meta: RequestMeta): Promise<void> {
  assertManage(ctx);
  const oldKey = await inTenant(ctx, async (tx) => {
    const banner = await tx.homeBanner.findFirst({ where: { id: bannerId, deletedAt: null }, select: { image: { select: { id: true, storageKey: true } } } });
    if (!banner) throw new NotFoundError("Banner not found.");
    await tx.homeBanner.update({ where: { id: bannerId }, data: { deletedAt: new Date(), isActive: false, imageFileId: null }, select: { id: true } });
    if (banner.image) await tx.fileAsset.delete({ where: { id: banner.image.id }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "home_banner.delete", entityType: "HomeBanner", entityId: bannerId }, meta);
    return banner.image?.storageKey ?? null;
  });
  if (oldKey) await getStorage().remove(oldKey);
}

/** Set or replace the picture of an image banner. The file type is detected from its bytes; max 2 MB. */
export async function setBannerImage(ctx: TenantContext, bannerId: string, bytes: Buffer, meta: RequestMeta): Promise<{ imageFileId: string }> {
  assertManage(ctx);
  if (!ctx.staffId) throw new ForbiddenError();
  const staffId = ctx.staffId;
  // Not this gym's banner: "not found" before anything about the file.
  const banner = await inTenant(ctx, (tx) => tx.homeBanner.findFirst({ where: { id: bannerId, deletedAt: null }, select: { kind: true } }));
  if (!banner) throw new NotFoundError("Banner not found.");
  if (banner.kind !== "IMAGE") throw new ValidationError("Only image banners have a picture.", { file: ["Only image banners have a picture."] });
  const image = inspectImage(bytes);
  const key = storageKey(ctx.gym.id, "home-banner", image.ext);
  const storage = getStorage();
  await storage.put(key, bytes);
  try {
    const { imageFileId, oldKey } = await inTenant(ctx, async (tx) => {
      const current = await tx.homeBanner.findFirst({ where: { id: bannerId, deletedAt: null }, select: { image: { select: { id: true, storageKey: true } } } });
      if (!current) throw new NotFoundError("Banner not found.");
      const asset = await tx.fileAsset.create({
        data: { gymId: ctx.gym.id, kind: "HOME_BANNER", storageKey: key, mimeType: image.mimeType, sizeBytes: bytes.length, sha256: image.sha256, uploadedById: staffId },
        select: { id: true },
      });
      await tx.homeBanner.update({ where: { id: bannerId }, data: { imageFileId: asset.id }, select: { id: true } });
      if (current.image) await tx.fileAsset.delete({ where: { id: current.image.id }, select: { id: true } });
      await recordAudit(tx, ctx, { action: "home_banner.image", entityType: "HomeBanner", entityId: bannerId, changes: { fileId: asset.id, bytes: bytes.length } }, meta);
      return { imageFileId: asset.id, oldKey: current.image?.storageKey ?? null };
    });
    if (oldKey) await storage.remove(oldKey);
    return { imageFileId };
  } catch (error) {
    await storage.remove(key); // don't leave orphaned files behind
    throw error;
  }
}
