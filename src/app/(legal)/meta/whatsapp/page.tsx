import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { whatsappConfig } from "@/server/meta/config";
import { getGymAccess, hasPermission } from "@/server/tenant";
import { ConnectClient } from "./connect-client";

export const metadata: Metadata = { title: "Connect WhatsApp" };

/**
 * Meta's Embedded Signup must be launched from a domain listed in the Meta app, so it runs here on
 * the main site, not on the gym's subdomain (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md).
 * Owners and managers of the gym only.
 */
export default async function ConnectWhatsAppPage({ searchParams }: { searchParams: Promise<{ gym?: string | string[] }> }) {
  const raw = (await searchParams).gym;
  const slug = typeof raw === "string" && /^[a-z0-9-]{1,60}$/.test(raw) ? raw : null;
  if (!slug) notFound();
  if (!(await getSessionUser())) redirect(`/login?callbackUrl=${encodeURIComponent(`/meta/whatsapp?gym=${slug}`)}`);
  const ctx = await getGymAccess(slug, "page:/meta/whatsapp");
  if (!ctx || !hasPermission(ctx, "marketing.manage") || !ctx.plan?.features.marketing) notFound();
  const cfg = whatsappConfig();
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <main className="mx-auto w-full max-w-xl px-4 py-10">
      <p className="text-sm font-semibold text-primary">GymPilot · {ctx.gym.name}</p>
      <h1 className="mt-2 text-2xl font-bold">Connect your WhatsApp Business number</h1>
      {cfg ? (
        <ConnectClient gymSlug={slug} appId={cfg.appId} configId={cfg.configId} graphVersion={cfg.graphVersion} nonce={nonce} />
      ) : (
        <p>WhatsApp isn&apos;t set up on this server yet.</p>
      )}
    </main>
  );
}
