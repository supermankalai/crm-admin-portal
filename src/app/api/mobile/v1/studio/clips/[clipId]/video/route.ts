import type { NextRequest } from "next/server";
import { verifyStudioSignature } from "@/server/mobile/files";
import { sendVideo, visibleClipFiles } from "@/server/services/studio/files";

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * GET /api/mobile/v1/studio/clips/:clipId/video?u&g&e&s — a Studio clip via a 5-minute signed link.
 * The link is issued only after the member's access was checked (POST …/play), so here only the
 * signature, expiry and the clip being visible are checked.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ clipId: string }> }) {
  const { clipId } = await params;
  if (!verifyStudioSignature(clipId, request.nextUrl.searchParams)) return notFound();
  const clip = await visibleClipFiles(clipId);
  if (!clip) return notFound();
  return sendVideo(clip.videoKey, request.headers.get("range"));
}
