"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { gymAction } from "@/server/actions/gym-action";
import { getRequestMeta } from "@/server/security/request-meta";
import { markLeavingContacted } from "@/server/services/analytics/leaving";

export const markLeavingContactedAction = gymAction({ permission: "reports.view", schema: z.object({ memberId: z.string().min(1).max(64) }), write: true }, async (ctx, input) => {
  await markLeavingContacted(ctx, input.memberId, await getRequestMeta());
  revalidatePath(`/g/${ctx.gym.slug}/analytics/leaving`);
  revalidatePath(`/g/${ctx.gym.slug}/analytics`);
  return { ok: true };
});
