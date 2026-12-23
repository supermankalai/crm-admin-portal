"use server";

import { revalidatePath } from "next/cache";
import { studioPlanTickSchema, studioSwitchSchema } from "@/lib/validation/studio";
import { gymAction } from "@/server/actions/gym-action";
import { getRequestMeta } from "@/server/security/request-meta";
import { setPlanIncludesStudio, setStudioEnabled } from "@/server/services/studio/settings";

const refresh = (slug: string) => {
  revalidatePath(`/g/${slug}/studio`);
  revalidatePath(`/g/${slug}/plans`);
};

export const setStudioEnabledAction = gymAction({ permission: "plans.manage", schema: studioSwitchSchema, write: true }, async (ctx, { enabled }) => {
  await setStudioEnabled(ctx, enabled, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { enabled };
});

export const setPlanIncludesStudioAction = gymAction({ permission: "plans.manage", schema: studioPlanTickSchema, write: true }, async (ctx, { planId, included }) => {
  await setPlanIncludesStudio(ctx, planId, included, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { included };
});
