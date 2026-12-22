"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { bannerActiveSchema, bannerIdSchema, homeBannerSchema, moveBannerSchema } from "@/lib/validation/banners";
import { gymAction, type ActionResult } from "@/server/actions/gym-action";
import { getRequestMeta } from "@/server/security/request-meta";
import { deleteBanner, moveBanner, saveBanner, setBannerActive, setBannerImage } from "@/server/services/banners/manage";

const refresh = (slug: string) => revalidatePath(`/g/${slug}/banners`);

// The banner's fields, plus its id when editing. Field errors keep flat keys ("title").
const saveSchema = z.intersection(z.object({ bannerId: z.string().min(1).max(40).optional() }), homeBannerSchema);

export const saveBannerAction = gymAction({ permission: "banners.manage", schema: saveSchema, write: true }, async (ctx, { bannerId, ...banner }) => {
  const r = await saveBanner(ctx, banner, await getRequestMeta(), bannerId);
  refresh(ctx.gym.slug);
  return r;
});

export const setBannerActiveAction = gymAction({ permission: "banners.manage", schema: bannerActiveSchema, write: true }, async (ctx, { bannerId, isActive }) => {
  await setBannerActive(ctx, bannerId, isActive, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { saved: true };
});

export const moveBannerAction = gymAction({ permission: "banners.manage", schema: moveBannerSchema, write: true }, async (ctx, { bannerId, direction }) => {
  await moveBanner(ctx, bannerId, direction, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { moved: true };
});

export const deleteBannerAction = gymAction({ permission: "banners.manage", schema: bannerIdSchema, write: true }, async (ctx, { bannerId }) => {
  await deleteBanner(ctx, bannerId, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { deleted: true };
});

const uploadImage = gymAction(
  { permission: "banners.manage", schema: bannerIdSchema.extend({ file: z.instanceof(File, { message: "Choose an image to upload" }) }), write: true },
  async (ctx, { bannerId, file }) => {
    const r = await setBannerImage(ctx, bannerId, Buffer.from(await file.arrayBuffer()), await getRequestMeta());
    refresh(ctx.gym.slug);
    return r;
  },
);

export async function uploadBannerImageAction(gymSlug: string, formData: FormData): Promise<ActionResult<{ imageFileId: string }>> {
  return uploadImage(gymSlug, { bannerId: formData.get("bannerId"), file: formData.get("file") });
}
