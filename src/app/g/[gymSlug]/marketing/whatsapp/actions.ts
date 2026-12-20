"use server";

import { revalidatePath } from "next/cache";
import { gymUrl } from "@/lib/gym-url";
import { emptySchema } from "@/lib/validation/marketing";
import { waBulkConsentSchema, waConnectSchema, waConsentSchema, waTemplateSchema } from "@/lib/validation/whatsapp";
import { gymAction } from "@/server/actions/gym-action";
import { AppError } from "@/server/errors";
import { publicUrl } from "@/server/http/public-url";
import { connectWhatsApp, disconnectWhatsApp } from "@/server/services/whatsapp/connect";
import { bulkConsent, setConsent } from "@/server/services/whatsapp/consent";
import { saveTemplate } from "@/server/services/whatsapp/templates";
import { refreshUsage } from "@/server/services/whatsapp/usage";
import { whatsappGraph } from "@/server/whatsapp/graph";

/** The WhatsApp tab's mutations (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md). Each service re-checks permission and plan. */

const refresh = (slug: string) => revalidatePath(`/g/${slug}/marketing`, "layout");

function graph() {
  const g = whatsappGraph();
  if (!g) throw new AppError("WhatsApp isn't set up on this server.", "wa_unavailable", 503);
  return g;
}

/** Called by the connect page (main site) with what Meta's sign-up window returned. */
export const connectWhatsAppAction = gymAction({ permission: "marketing.manage", schema: waConnectSchema, write: true }, async (ctx, input) => {
  const r = await connectWhatsApp(ctx, graph(), input);
  refresh(ctx.gym.slug);
  return { ...r, redirect: gymUrl(ctx.gym.slug, "/marketing/whatsapp", publicUrl("/").origin) };
});

export const disconnectWhatsAppAction = gymAction({ permission: "marketing.manage", schema: emptySchema, write: true }, async (ctx) => {
  await disconnectWhatsApp(ctx, graph());
  refresh(ctx.gym.slug);
});

/** Switch a message on/off, change its wording (sent to Meta for approval) or its "days before". */
export const saveWhatsAppTemplateAction = gymAction({ permission: "marketing.manage", schema: waTemplateSchema, write: true }, async (ctx, input) => {
  const r = await saveTemplate(ctx, graph(), input);
  refresh(ctx.gym.slug);
  return r;
});

export const bulkWhatsAppConsentAction = gymAction({ permission: "marketing.manage", schema: waBulkConsentSchema, write: true }, async (ctx, input) => {
  const r = await bulkConsent(ctx, input.confirm);
  revalidatePath(`/g/${ctx.gym.slug}`, "layout");
  return r;
});

export const refreshWhatsAppUsageAction = gymAction({ permission: "marketing.manage", schema: emptySchema, write: true }, async (ctx) => {
  await refreshUsage(ctx, graph());
  refresh(ctx.gym.slug);
});

/** The member page's WhatsApp switch. */
export const setWhatsAppConsentAction = gymAction({ permission: "members.edit", schema: waConsentSchema, write: true }, async (ctx, input) => {
  await setConsent(ctx, input);
  revalidatePath(`/g/${ctx.gym.slug}/members/${input.memberId}`);
});
