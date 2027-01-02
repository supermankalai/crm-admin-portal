import { NextResponse, type NextRequest } from "next/server";
import { expenseFiltersSchema } from "@/lib/validation/expenses";
import { FeatureNotInPlanError, ForbiddenError } from "@/server/errors";
import { logger } from "@/server/logger";
import { metaFromHeaders } from "@/server/security/request-meta";
import { exportExpenses } from "@/server/services/expenses/expenses";
import { getGymAccess } from "@/server/tenant";

/**
 * GET /api/g/:gymSlug/expenses/export?month=&category=&method=&status=&location=&q= → CSV of the
 * month's expenses as filtered on Money › Expenses. Owners and managers, with the plan's CSV
 * feature. 404 for anyone who isn't staff of this gym.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ gymSlug: string }> }) {
  const { gymSlug } = await params;
  const ctx = await getGymAccess(gymSlug, `GET /api/g/${gymSlug}/expenses/export`);
  if (!ctx) return new NextResponse("Not found", { status: 404 });

  const filters = expenseFiltersSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  try {
    const { filename, csv } = await exportExpenses(ctx, filters, metaFromHeaders(request.headers));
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
    if (error instanceof ForbiddenError) return new NextResponse("You don't have permission to export expenses.", { status: 403 });
    logger.error("expenses export failed", { error });
    return new NextResponse("The export failed. Please try again.", { status: 500 });
  }
}
