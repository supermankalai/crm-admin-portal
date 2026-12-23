import { sendThumb, visibleClipFiles } from "@/server/services/studio/files";

/** GET /api/studio/thumbs/:clipId — a Studio clip's still image. Not secret: no sign-in, cached a day. */
export async function GET(_request: Request, { params }: { params: Promise<{ clipId: string }> }) {
  const { clipId } = await params;
  const clip = await visibleClipFiles(clipId);
  if (!clip) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return sendThumb(clip.thumbKey);
}
