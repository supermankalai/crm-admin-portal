import "server-only";
import { BUILTIN_FOODS, type DietCategory, type FoodType } from "@/domain/diet";
import type { DietFoodInput } from "@/lib/validation/diet";
import { recordAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { NotFoundError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { getStorage, inspectImage, storageKey } from "@/server/storage";
import { assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { coach } from "../fitness/common";

/**
 * The gym's food library. The built-in Indian foods are copied in the first time staff open it
 * (so each gym can change values or archive them); gyms add their own foods with a photo.
 * Foods are archived, never deleted: plans keep pointing at them.
 */

export const FOOD_SELECT = {
  id: true,
  builtinKey: true,
  name: true,
  category: true,
  foodType: true,
  portion: true,
  kcal: true,
  proteinDg: true,
  carbsDg: true,
  fatDg: true,
  photoId: true,
  archivedAt: true,
} as const;

export type FoodView = {
  id: string;
  builtinKey: string | null;
  name: string;
  category: DietCategory;
  foodType: FoodType;
  portion: string;
  kcal: number;
  proteinDg: number;
  carbsDg: number;
  fatDg: number;
  photoId: string | null;
  archived: boolean;
};

export function foodView(f: { archivedAt: Date | null } & Omit<FoodView, "archived">): FoodView {
  const { archivedAt, ...rest } = f;
  return { ...rest, archived: archivedAt !== null };
}

/** Copy in any built-in food this gym doesn't have yet (an archived one still counts as had). */
export async function ensureBuiltinFoods(tx: Tx, gymId: string) {
  const have = await tx.dietFood.count({ where: { builtinKey: { not: null } } });
  if (have >= BUILTIN_FOODS.length) return;
  await tx.dietFood.createMany({
    data: BUILTIN_FOODS.map((f) => ({ gymId, builtinKey: f.key, name: f.name, category: f.category, foodType: f.foodType, portion: f.portion, kcal: f.kcal, proteinDg: f.proteinDg, carbsDg: f.carbsDg, fatDg: f.fatDg })),
    skipDuplicates: true,
  });
}

export async function listFoods(ctx: TenantContext, filters: { q?: string; category?: DietCategory; foodType?: FoodType; archived?: "1" } = {}) {
  coach(ctx);
  return inTenant(ctx, async (tx) => {
    // A paused gym can still look, but nothing is written for it.
    if (ctx.access.writable && !ctx.supportSessionId) await ensureBuiltinFoods(tx, ctx.gym.id);
    const rows = await tx.dietFood.findMany({
      where: {
        archivedAt: filters.archived ? { not: null } : null,
        ...(filters.category ? { category: filters.category } : {}),
        ...(filters.foodType ? { foodType: filters.foodType } : {}),
        ...(filters.q ? { name: { contains: filters.q, mode: "insensitive" as const } } : {}),
      },
      orderBy: [{ category: "asc" }, { name: "asc" }],
      take: 500,
      select: FOOD_SELECT,
    });
    const counts = await tx.dietFood.groupBy({ by: ["category"], where: { archivedAt: null }, _count: { _all: true } });
    return { foods: rows.map(foodView), countByCategory: Object.fromEntries(counts.map((c) => [c.category, c._count._all])) as Partial<Record<DietCategory, number>> };
  });
}

/** How many plans use each food (the detail panel shows it before archiving). */
export async function foodUsage(ctx: TenantContext, foodId: string) {
  coach(ctx);
  return inTenant(ctx, async (tx) => {
    const plans = await tx.dietPlan.count({ where: { status: { not: "ARCHIVED" }, meals: { some: { items: { some: { foodId } } } } } });
    return { plans };
  });
}

async function assertUniqueName(tx: Tx, name: string, exceptId?: string) {
  const clash = await tx.dietFood.findFirst({ where: { name: { equals: name, mode: "insensitive" }, archivedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  if (clash) throw new ValidationError("There's already a food with this name.", { name: ["There's already a food with this name."] });
}

const values = (input: DietFoodInput) => ({
  name: input.name,
  category: input.category,
  foodType: input.foodType,
  portion: input.portion,
  kcal: input.kcal,
  proteinDg: input.protein,
  carbsDg: input.carbs,
  fatDg: input.fat,
});

export async function createFood(ctx: TenantContext, input: DietFoodInput, meta: RequestMeta) {
  coach(ctx);
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    await assertUniqueName(tx, input.name);
    const row = await tx.dietFood.create({ data: { gymId: ctx.gym.id, ...values(input) }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "diet_food.create", entityType: "DietFood", entityId: row.id, changes: { name: input.name } }, meta);
    return { foodId: row.id };
  });
}

export async function updateFood(ctx: TenantContext, foodId: string, input: DietFoodInput, meta: RequestMeta) {
  coach(ctx);
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    const food = await tx.dietFood.findFirst({ where: { id: foodId }, select: { id: true } });
    if (!food) throw new NotFoundError("Food not found.");
    await assertUniqueName(tx, input.name, foodId);
    await tx.dietFood.update({ where: { id: foodId }, data: values(input), select: { id: true } });
    await recordAudit(tx, ctx, { action: "diet_food.update", entityType: "DietFood", entityId: foodId, changes: values(input) }, meta);
    return { foodId };
  });
}

export async function setFoodArchived(ctx: TenantContext, foodId: string, archived: boolean, meta: RequestMeta) {
  coach(ctx);
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    const food = await tx.dietFood.findFirst({ where: { id: foodId }, select: { id: true, name: true } });
    if (!food) throw new NotFoundError("Food not found.");
    if (!archived) await assertUniqueName(tx, food.name, foodId);
    await tx.dietFood.update({ where: { id: foodId }, data: { archivedAt: archived ? new Date() : null }, select: { id: true } });
    await recordAudit(tx, ctx, { action: archived ? "diet_food.archive" : "diet_food.restore", entityType: "DietFood", entityId: foodId }, meta);
    return { archived };
  });
}

/** A gym's own photo for a food (replaces the built-in one, if any). */
export async function setFoodPhoto(ctx: TenantContext, foodId: string, bytes: Buffer, meta: RequestMeta): Promise<{ photoId: string }> {
  const c = coach(ctx);
  assertWritable(ctx);
  const exists = await inTenant(ctx, (tx) => tx.dietFood.count({ where: { id: foodId } }));
  if (!exists) throw new NotFoundError("Food not found.");
  const image = inspectImage(bytes);
  const key = storageKey(ctx.gym.id, "food-photo", image.ext);
  const storage = getStorage();
  await storage.put(key, bytes);
  try {
    const { photoId, oldKey } = await inTenant(ctx, async (tx) => {
      const food = await tx.dietFood.findFirst({ where: { id: foodId }, select: { photo: { select: { id: true, storageKey: true } } } });
      if (!food) throw new NotFoundError("Food not found.");
      const asset = await tx.fileAsset.create({
        data: { gymId: ctx.gym.id, kind: "FOOD_PHOTO", storageKey: key, mimeType: image.mimeType, sizeBytes: bytes.length, sha256: image.sha256, uploadedById: c.staffId },
        select: { id: true },
      });
      await tx.dietFood.update({ where: { id: foodId }, data: { photoId: asset.id }, select: { id: true } });
      if (food.photo) await tx.fileAsset.delete({ where: { id: food.photo.id }, select: { id: true } });
      await recordAudit(tx, ctx, { action: "diet_food.photo", entityType: "DietFood", entityId: foodId, changes: { fileId: asset.id, bytes: bytes.length } }, meta);
      return { photoId: asset.id, oldKey: food.photo?.storageKey ?? null };
    });
    if (oldKey) await storage.remove(oldKey);
    return { photoId };
  } catch (error) {
    await storage.remove(key); // don't leave orphaned files behind
    throw error;
  }
}
