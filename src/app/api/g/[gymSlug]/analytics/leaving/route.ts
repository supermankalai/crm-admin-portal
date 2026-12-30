import { NextResponse, type NextRequest } from "next/server";
import { FeatureNotInPlanError, ForbiddenError } from "@/server/errors";
import { logger } from "@/server/logger";
import { metaFromHeaders } from "@/server/security/request-meta";
import { exportLeaving } from "@/server/services/analytics/leaving";
import { getGymAccess } from "@/server/tenant";

/**
 * GET /api/g/:gymSlug/analytics/leaving → CSV of Analytics → Likely to leave, for calling. Needs the
 * export permission and the plan's CSV feature. 404 for anyone who isn't staff of this gym.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ gymSlug: string }> }) {
  const { gymSlug } = await params;
  const ctx = await getGymAccess(gymSlug, `GET /api/g/${gymSlug}/analytics/leaving`);
  if (!ctx) return new NextResponse("Not found", { status: 404 });
  try {
    const { filename, csv } = await exportLeaving(ctx, metaFromHeaders(request.headers));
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
    if (error instanceof ForbiddenError) return new NextResponse("You don't have permission to export this list.", { status: 403 });
    logger.error("likely-to-leave export failed", { error });
    return new NextResponse("The export failed. Please try again.", { status: 500 });
  }
}
