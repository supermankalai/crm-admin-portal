import { NextResponse, type NextRequest } from "next/server";
import { DOOR_HOWS, DOOR_RESULTS, doorRange, type DoorHow, type DoorResult } from "@/domain/door-log";
import { FeatureNotInPlanError, ForbiddenError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { metaFromHeaders } from "@/server/security/request-meta";
import { exportDoorLog } from "@/server/services/door-log";
import { todayFor } from "@/server/services/members/shared";
import { getGymAccess } from "@/server/tenant";

/**
 * GET /api/g/:gymSlug/check-ins/export?from=&to=&result=&how=&loc=&q= → CSV download of the
 * Check-ins page as filtered. Needs the export permission and the plan's CSV feature. 404 for
 * anyone who isn't staff of this gym.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ gymSlug: string }> }) {
  const { gymSlug } = await params;
  const ctx = await getGymAccess(gymSlug, `GET /api/g/${gymSlug}/check-ins/export`);
  if (!ctx) return new NextResponse("Not found", { status: 404 });

  const sp = request.nextUrl.searchParams;
  const result = sp.get("result") ?? "";
  const how = sp.get("how") ?? "";
  const filter = {
    ...doorRange(sp.get("from") ?? undefined, sp.get("to") ?? undefined, todayFor(ctx)),
    result: (DOOR_RESULTS as readonly string[]).includes(result) ? (result as DoorResult) : undefined,
    how: (DOOR_HOWS as readonly string[]).includes(how) ? (how as DoorHow) : undefined,
    locationId: /^[a-z0-9]{10,40}$/.test(sp.get("loc") ?? "") ? sp.get("loc")! : undefined,
    q: (sp.get("q") ?? "").trim().slice(0, 100) || undefined,
  };
  try {
    const { filename, csv } = await exportDoorLog(ctx, filter, metaFromHeaders(request.headers));
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof FeatureNotInPlanError) return new NextResponse(error.message, { status: 402 });
    if (error instanceof ForbiddenError) return new NextResponse("You don't have permission to export check-ins.", { status: 403 });
    if (error instanceof ValidationError) return new NextResponse(error.message, { status: 400 });
    logger.error("check-ins export failed", { error });
    return new NextResponse("The export failed. Please try again.", { status: 500 });
  }
}
