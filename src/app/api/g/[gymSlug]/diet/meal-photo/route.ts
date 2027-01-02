import { NextResponse } from "next/server";
import { isDateString } from "@/domain/dates";
import { readMealPhotoAsStaff } from "@/server/services/diet/member";
import { getGymAccess, hasPermission } from "@/server/tenant";

/**
 * GET /api/g/:gymSlug/diet/meal-photo?member=&meal=&date= — a member's meal photo, for managers
 * and the member's own trainers only (RLS). 404 for everyone else.
 */
export async function GET(request: Request, { params }: { params: Promise<{ gymSlug: string }> }) {
  const { gymSlug } = await params;
  const q = new URL(request.url).searchParams;
  const memberId = q.get("member") ?? "";
  const mealId = q.get("meal") ?? "";
  const onDate = q.get("date") ?? "";
  const notFound = () => new NextResponse("Not found", { status: 404 });
  if (!/^[\w-]{10,64}$/.test(memberId) || !/^[\w-]{10,64}$/.test(mealId) || !isDateString(onDate)) return notFound();
  const ctx = await getGymAccess(gymSlug, `GET /api/g/${gymSlug}/diet/meal-photo`);
  if (!ctx || !hasPermission(ctx, "workouts.manage") || !ctx.staffId) return notFound();
  const photo = await readMealPhotoAsStaff(ctx, memberId, { mealId, onDate });
  if (!photo) return notFound();
  return new NextResponse(new Uint8Array(photo.bytes), {
    headers: {
      "Content-Type": photo.mimeType,
      "Content-Length": String(photo.bytes.length),
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
    },
  });
}
