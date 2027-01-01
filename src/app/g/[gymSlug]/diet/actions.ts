"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createDietPlanSchema, dietFoodSchema, dietPlanSchema, giveDietPlanSchema } from "@/lib/validation/diet";
import { gymAction, type ActionResult } from "@/server/actions/gym-action";
import { getRequestMeta } from "@/server/security/request-meta";
import { createFood, setFoodArchived, setFoodPhoto, updateFood } from "@/server/services/diet/foods";
import { createDietPlan, giveDietPlan, setDietPlanStatus, updateDietPlan } from "@/server/services/diet/plans";

const refresh = (slug: string) => revalidatePath(`/g/${slug}/diet`, "layout");
const id = z.string().trim().min(1).max(64);

// ── Food library ──

export const saveFoodAction = gymAction({ permission: "workouts.manage", schema: dietFoodSchema.extend({ foodId: id.optional() }), write: true }, async (ctx, { foodId, ...input }) => {
  const meta = await getRequestMeta();
  const r = foodId ? await updateFood(ctx, foodId, input, meta) : await createFood(ctx, input, meta);
  refresh(ctx.gym.slug);
  return r;
});

export const archiveFoodAction = gymAction({ permission: "workouts.manage", schema: z.object({ foodId: id, archived: z.boolean() }), write: true }, async (ctx, { foodId, archived }) => {
  const r = await setFoodArchived(ctx, foodId, archived, await getRequestMeta());
  refresh(ctx.gym.slug);
  return r;
});

const uploadPhoto = gymAction(
  { permission: "workouts.manage", schema: z.object({ foodId: id, file: z.instanceof(File, { message: "Choose an image to upload" }) }), write: true },
  async (ctx, { foodId, file }) => {
    const r = await setFoodPhoto(ctx, foodId, Buffer.from(await file.arrayBuffer()), await getRequestMeta());
    refresh(ctx.gym.slug);
    return r;
  },
);

export async function uploadFoodPhotoAction(gymSlug: string, formData: FormData): Promise<ActionResult<{ photoId: string }>> {
  return uploadPhoto(gymSlug, { foodId: formData.get("foodId"), file: formData.get("file") });
}

// ── Plans ──

export const saveDietPlanAction = gymAction(
  { permission: "workouts.manage", schema: z.union([z.object({ planId: id, plan: dietPlanSchema }), createDietPlanSchema]), write: true },
  async (ctx, input) => {
    const meta = await getRequestMeta();
    const r = "planId" in input ? await updateDietPlan(ctx, input.planId, input.plan, meta) : await createDietPlan(ctx, input, meta);
    refresh(ctx.gym.slug);
    return r;
  },
);

export const setDietPlanStatusAction = gymAction(
  { permission: "workouts.manage", schema: z.object({ planId: id, status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]) }), write: true },
  async (ctx, { planId, status }) => {
    const r = await setDietPlanStatus(ctx, planId, status, await getRequestMeta());
    refresh(ctx.gym.slug);
    return r;
  },
);

export const giveDietPlanAction = gymAction({ permission: "workouts.manage", schema: giveDietPlanSchema.extend({ planId: id }), write: true }, async (ctx, { planId, ...input }) => {
  const r = await giveDietPlan(ctx, planId, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  revalidatePath(`/g/${ctx.gym.slug}/members/${input.memberId}`);
  return r;
});
