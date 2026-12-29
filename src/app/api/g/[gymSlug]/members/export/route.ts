import { NextResponse, type NextRequest } from "next/server";
import { memberListQuerySchema } from "@/lib/validation/members";
import { FeatureNotInPlanError, ForbiddenError } from "@/server/errors";
import { logger } from "@/server/logger";
import { metaFromHeaders } from "@/server/security/request-meta";
import { exportMembers } from "@/server/services/members/export";
import { getGymAccess } from "@/server/tenant";

/**
 * GET /api/g/:gymSlug/members/export?status=&q=&planId=&lastVisit=&joined=&trainerId= → CSV download
 * of the members list as filtered on the page. Needs the export permission and the plan's CSV
 * feature. 404 for anyone who isn't staff of this gym.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ gymSlug: string }> }) {
  const { gymSlug } = await params;
  const ctx = await getGymAccess(gymSlug, `GET /api/g/${gymSlug}/members/export`);
  if (!ctx) return new NextResponse("Not found", { status: 404 });

  const raw = Object.fromEntries([...request.nextUrl.searchParams].filter(([k, v]) => v !== "" && k !== "page"));
  const parsed = memberListQuerySchema.omit({ page: true }).safeParse(raw);
  if (!parsed.success) return new NextResponse("Those filters aren't valid.", { status: 400 });
  try {
    const { filename, csv } = await exportMembers(ctx, parsed.data, metaFromHeaders(request.headers));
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
    if (error instanceof ForbiddenError) return new NextResponse("You don't have permission to export members.", { status: 403 });
    logger.error("member export failed", { error });
    return new NextResponse("The export failed. Please try again.", { status: 500 });
  }
}
