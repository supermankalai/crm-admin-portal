import type { Metadata } from "next";
import { AccessDenied } from "@/components/access-denied";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { PtClientView } from "../../pt-client-view";

export const metadata: Metadata = { title: "PT client" };

export default async function PtClientPage({ params }: { params: Promise<{ gymSlug: string; memberId: string }> }) {
  const { gymSlug, memberId } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "workouts.manage") || !ctx.staffId) return <AccessDenied what="personal training" />;
  return <PtClientView ctx={ctx} gymSlug={gymSlug} memberId={memberId} variant="page" />;
}
