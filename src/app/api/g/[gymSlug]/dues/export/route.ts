import { NextResponse, type NextRequest } from "next/server";
import { DUES_SORTS, DUES_VIEWS, type DuesSort, type DuesView } from "@/domain/dues";
import { FeatureNotInPlanError, ForbiddenError } from "@/server/errors";
import { logger } from "@/server/logger";
import { metaFromHeaders } from "@/server/security/request-meta";
import { exportDues } from "@/server/services/billing/dues";
import { getGymAccess } from "@/server/tenant";

/**
 * GET /api/g/:gymSlug/dues/export?view=&sort=&q= → CSV download of Pending payments as filtered on
 * the page, one row per open invoice. Needs the export permission and the plan's CSV feature. 404
 * for anyone who isn't staff of this gym.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ gymSlug: string }> }) {
  const { gymSlug } = await params;
  const ctx = await getGymAccess(gymSlug, `GET /api/g/${gymSlug}/dues/export`);
  if (!ctx) return new NextResponse("Not found", { status: 404 });

  const sp = request.nextUrl.searchParams;
  const view = sp.get("view") ?? "";
  const sort = sp.get("sort") ?? "";
  const opts = {
    view: (DUES_VIEWS as readonly string[]).includes(view) ? (view as DuesView) : undefined,
    sort: Object.hasOwn(DUES_SORTS, sort) ? (sort as DuesSort) : undefined,
    q: (sp.get("q") ?? "").trim().slice(0, 100) || undefined,
  };
  try {
    const { filename, csv } = await exportDues(ctx, opts, metaFromHeaders(request.headers));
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
    if (error instanceof ForbiddenError) return new NextResponse("You don't have permission to export pending payments.", { status: 403 });
    logger.error("pending payments export failed", { error });
    return new NextResponse("The export failed. Please try again.", { status: 500 });
  }
}
