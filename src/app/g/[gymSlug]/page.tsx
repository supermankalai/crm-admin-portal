import { gymBase } from "@/lib/gym-url";
import { redirect } from "next/navigation";
import { requireGymAccess } from "@/server/tenant";

export default async function GymIndex({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  redirect(`${gymBase(ctx.gym.slug)}/dashboard`);
}
