import { redirect } from "next/navigation";
import { gymBase } from "@/lib/gym-url";
import { requireGymAccess } from "@/server/tenant";

/** Money → Reports moved into Analytics (2026-12-30). Old links and bookmarks land on the matching page. */
const MOVED: Record<string, string> = { revenue: "money", attendance: "visits", retention: "members", classes: "classes", trainers: "classes" };

export default async function ReportsMoved({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<{ tab?: string; from?: string; to?: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  const sp = await searchParams;
  const page = MOVED[sp.tab ?? ""] ?? "money";
  const query = sp.from && sp.to ? `?from=${encodeURIComponent(sp.from)}&to=${encodeURIComponent(sp.to)}` : "";
  redirect(`${gymBase(ctx.gym.slug)}/analytics/${page}${query}`);
}
