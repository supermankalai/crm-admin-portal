import { NextResponse, type NextRequest } from "next/server";
import { sharedCookieDomain } from "@/lib/gym-url";
import { AppError } from "@/server/errors";
import { publicUrl } from "@/server/http/public-url";
import { logger } from "@/server/logger";
import { META_STATE_COOKIE, META_STATE_MAX_AGE, startConnect } from "@/server/services/marketing/meta/connect";
import { getGymAccess } from "@/server/tenant";

/**
 * GET /api/g/:gymSlug/marketing/meta/connect → Meta's Facebook Login for Business window
 * (docs/MARKETING_META.md D2). A plain link (not a form), so the redirect to facebook.com isn't
 * blocked by the form-action CSP. Owners and managers only; 404 for anyone else's gym.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ gymSlug: string }> }) {
  const { gymSlug } = await params;
  const ctx = await getGymAccess(gymSlug, `GET /api/g/${gymSlug}/marketing/meta/connect`);
  if (!ctx) return new NextResponse("Not found", { status: 404 });
  const back = publicUrl(`/g/${gymSlug}/marketing/meta`);
  try {
    const { url, cookie } = startConnect(ctx);
    const res = NextResponse.redirect(url, 302);
    res.cookies.set(META_STATE_COOKIE, cookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/meta",
      // Set on a gym subdomain, read by the callback on the main site.
      domain: sharedCookieDomain(),
      maxAge: META_STATE_MAX_AGE,
    });
    return res;
  } catch (error) {
    if (!(error instanceof AppError)) logger.error("meta connect start failed", { error });
    back.searchParams.set("error", error instanceof AppError && error.code === "meta_unavailable" ? "unavailable" : "not_allowed");
    return NextResponse.redirect(back, 302);
  }
}
