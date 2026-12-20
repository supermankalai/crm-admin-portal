"use server";

import { revalidatePath } from "next/cache";
import { gymUrl } from "@/lib/gym-url";
import { emptySchema } from "@/lib/validation/marketing";
import { waConnectSchema } from "@/lib/validation/whatsapp";
import { gymAction } from "@/server/actions/gym-action";
import { AppError } from "@/server/errors";
import { publicUrl } from "@/server/http/public-url";
import { connectWhatsApp, disconnectWhatsApp } from "@/server/services/whatsapp/connect";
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
