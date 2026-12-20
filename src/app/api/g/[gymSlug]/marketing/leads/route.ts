import { NextResponse, type NextRequest } from "next/server";
import { localDate } from "@/domain/dates";
import { LEAD_SOURCES, LEAD_STAGES, type LeadSource, type LeadStage } from "@/domain/marketing";
import { FeatureNotInPlanError, ForbiddenError } from "@/server/errors";
import { logger } from "@/server/logger";
import { metaFromHeaders } from "@/server/security/request-meta";
import { leadsCsv } from "@/server/services/marketing/queries";
import { getGymAccess } from "@/server/tenant";

/**
 * GET /api/g/:gymSlug/marketing/leads?q=&source=&staff=&stage= → leads as CSV (owners and managers
 * with the export permission, on plans with marketing and CSV export). 404 for anyone else's gym.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ gymSlug: string }> }) {
  const { gymSlug } = await params;
  const ctx = await getGymAccess(gymSlug, `GET /api/g/${gymSlug}/marketing/leads`);
  if (!ctx) return new NextResponse("Not found", { status: 404 });
  const sp = request.nextUrl.searchParams;
  const source = sp.get("source") ?? "";
  const stage = sp.get("stage") ?? "";
  try {
    const csv = await leadsCsv(
      ctx,
      {
        q: sp.get("q")?.slice(0, 80) || undefined,
        source: (LEAD_SOURCES as readonly string[]).includes(source) ? (source as LeadSource) : undefined,
        stage: (LEAD_STAGES as readonly string[]).includes(stage) ? (stage as LeadStage) : undefined,
        staffId: sp.get("staff") || undefined,
      },
      metaFromHeaders(request.headers)
    );
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="leads-${localDate(new Date(), ctx.gym.timezone)}.csv"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof FeatureNotInPlanError) return new NextResponse(error.message, { status: 402 });
    if (error instanceof ForbiddenError) return new NextResponse("You don't have permission to export leads.", { status: 403 });
    logger.error("leads export failed", { error });
    return new NextResponse("The export failed. Please try again.", { status: 500 });
  }
}
