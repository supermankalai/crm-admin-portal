"use server";

import { revalidatePath } from "next/cache";
import {
  assignLeadSchema,
  bookTrialSchema,
  deleteLeadSchema,
  followUpSchema,
  leadIdSchema,
  leadInputSchema,
  leadUpdateSchema,
  linkMemberSchema,
  emptySchema,
  metaConnectionSchema,
  metaDatasetSchema,
  logActivitySchema,
  markLostSchema,
  marketingSettingsSchema,
  moveStageSchema,
} from "@/lib/validation/marketing";
import { gymAction } from "@/server/actions/gym-action";
import { AppError } from "@/server/errors";
import { metaGraph } from "@/server/meta/graph";
import { getRequestMeta } from "@/server/security/request-meta";
import { assignLead, createLead, deleteLead, linkMember, logActivity, markLost, moveStage, reopenLead, resumeAutomatic, setFollowUp, stopAutomatic, updateLead } from "@/server/services/marketing/leads";
import { datasetChoices, disconnectMeta, saveConnection, setDataset } from "@/server/services/marketing/meta/connect";
import { refreshSpend } from "@/server/services/marketing/meta/spend";
import { leadFormOptions } from "@/server/services/marketing/queries";
import { bookTrial, updateMarketingSettings } from "@/server/services/marketing/trial";
import { updateGuestPassSettings } from "@/server/services/marketing/guest-pass";
import { guestPassSettingsSchema } from "@/lib/validation/guest-freeze";
import { hasPermission } from "@/server/tenant";

/** The marketing module's mutations (docs/MARKETING.md). Each service re-checks permission and plan; RLS checks again. */

const refresh = (slug: string) => revalidatePath(`/g/${slug}/marketing`, "layout");

/** The Add lead form's lists, for the "Add enquiry" shortcut in the top bar (loaded when it is pressed). */
export const leadFormOptionsAction = gymAction({ permission: "leads.manage", schema: emptySchema, write: true }, async (ctx) => ({
  ...(await leadFormOptions(ctx)),
  canAssignOthers: hasPermission(ctx, "marketing.manage"),
}));

export const createLeadAction = gymAction({ permission: "leads.manage", schema: leadInputSchema, write: true }, async (ctx, input) => {
  const r = await createLead(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return r;
});

export const updateLeadAction = gymAction({ permission: "leads.manage", schema: leadUpdateSchema, write: true }, async (ctx, input) => {
  const r = await updateLead(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return r;
});

export const assignLeadAction = gymAction({ permission: "leads.manage", schema: assignLeadSchema, write: true }, async (ctx, input) => {
  await assignLead(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
});

export const moveStageAction = gymAction({ permission: "leads.manage", schema: moveStageSchema, write: true }, async (ctx, input) => {
  await moveStage(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
});

export const markLostAction = gymAction({ permission: "leads.manage", schema: markLostSchema, write: true }, async (ctx, input) => {
  await markLost(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
});

export const reopenLeadAction = gymAction({ permission: "leads.manage", schema: leadIdSchema, write: true }, async (ctx, input) => {
  await reopenLead(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
});

/** "Stop automatic messages" / "Turn back on" on the lead page (follow-ups part 2). */
export const stopAutomaticAction = gymAction({ permission: "leads.manage", schema: leadIdSchema, write: true }, async (ctx, input) => {
  await stopAutomatic(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
});

export const resumeAutomaticAction = gymAction({ permission: "leads.manage", schema: leadIdSchema, write: true }, async (ctx, input) => {
  await resumeAutomatic(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
});

export const setFollowUpAction = gymAction({ permission: "leads.manage", schema: followUpSchema, write: true }, async (ctx, input) => {
  await setFollowUp(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
});

export const logActivityAction = gymAction({ permission: "leads.manage", schema: logActivitySchema, write: true }, async (ctx, input) => {
  const r = await logActivity(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return r;
});

export const linkMemberAction = gymAction({ permission: "leads.manage", schema: linkMemberSchema, write: true }, async (ctx, input) => {
  await linkMember(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
});

export const bookTrialAction = gymAction({ permission: "leads.manage", schema: bookTrialSchema, write: true }, async (ctx, input) => {
  const r = await bookTrial(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  revalidatePath(`/g/${ctx.gym.slug}/members`, "layout");
  return r;
});

export const deleteLeadAction = gymAction({ permission: "marketing.manage", schema: deleteLeadSchema, write: true }, async (ctx, input) => {
  const r = await deleteLead(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return r;
});

export const marketingSettingsAction = gymAction({ permission: "marketing.manage", schema: marketingSettingsSchema, write: true }, async (ctx, input) => {
  await updateMarketingSettings(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
});

/** Guest passes members send from the app, and the days a member earns when a friend joins. */
export const guestPassSettingsAction = gymAction({ permission: "marketing.manage", schema: guestPassSettingsSchema, write: true }, async (ctx, input) => {
  await updateGuestPassSettings(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
});

// Meta lead ads (docs/MARKETING_META.md). The services check marketing.manage, the plan and writability again.

function graph() {
  const g = metaGraph();
  if (!g) throw new AppError("Meta connect isn't set up on this server.", "meta_unavailable", 503);
  return g;
}

export const saveMetaConnectionAction = gymAction({ permission: "marketing.manage", schema: metaConnectionSchema, write: true }, async (ctx, input) => {
  await saveConnection(ctx, graph(), input);
  refresh(ctx.gym.slug);
});

export const disconnectMetaAction = gymAction({ permission: "marketing.manage", schema: emptySchema, write: true }, async (ctx) => {
  await disconnectMeta(ctx, graph());
  refresh(ctx.gym.slug);
});

export const refreshMetaSpendAction = gymAction({ permission: "marketing.manage", schema: emptySchema, write: true }, async (ctx) => {
  await refreshSpend(ctx, graph());
  refresh(ctx.gym.slug);
});

export const setMetaDatasetAction = gymAction({ permission: "marketing.manage", schema: metaDatasetSchema, write: true }, async (ctx, input) => {
  await setDataset(ctx, graph(), input.datasetId);
  refresh(ctx.gym.slug);
});

export const lookAgainDatasetsAction = gymAction({ permission: "marketing.manage", schema: emptySchema, write: false }, async (ctx) => datasetChoices(ctx, graph()));
