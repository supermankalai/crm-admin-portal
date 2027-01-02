import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/server/db/context";
import { toMobileUser } from "@/server/mobile/auth";
import { verifyMealPhotoSignature } from "@/server/mobile/files";
import { readMealPhotoByLogAsMember, readMealPhotoByLogAsStaff } from "@/server/services/diet/member";
import { resolveMemberContext } from "@/server/tenant/member";
import { resolveTenantByGymId } from "@/server/tenant/resolve";

const notFound = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * GET /api/mobile/v1/meal-photos/:logId?u&g&e&s — a diet meal photo via a 5-minute signed URL.
 * Access is checked again here: the member themselves, one of their assigned trainers, or a manager (RLS).
 * Anyone else gets a 404.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ logId: string }> }) {
  const { logId } = await params;
  if (!/^[\w-]{10,64}$/.test(logId)) return notFound();
  const who = verifyMealPhotoSignature(logId, request.nextUrl.searchParams);
  if (!who) return notFound();

  const dbUser = await withUser(who.userId, (tx) => tx.user.findUnique({ where: { id: who.userId }, select: { id: true, name: true, email: true, isSuperAdmin: true } }));
  if (!dbUser) return notFound();
  const user = toMobileUser(dbUser);
  const staff = await resolveTenantByGymId(user, who.gymId);
  let photo: { mimeType: string; bytes: Buffer } | null = null;
  if (staff) photo = await readMealPhotoByLogAsStaff(staff, logId);
  else {
    const member = await resolveMemberContext(user, { id: who.gymId });
    if (member) photo = await readMealPhotoByLogAsMember(member, logId);
  }
  if (!photo) return notFound();

  return new NextResponse(new Uint8Array(photo.bytes), {
    headers: {
      "Content-Type": photo.mimeType,
      "Content-Length": String(photo.bytes.length),
      // Private: the device may keep it for the link's lifetime, shared caches never.
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
