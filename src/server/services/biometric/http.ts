import "server-only";
import type { NextRequest } from "next/server";
import { logger } from "@/server/logger";
import { hit } from "@/server/security/rate-limit";
import { metaFromHeaders } from "@/server/security/request-meta";
import type { DeviceCall } from "./protocol";

/**
 * Plumbing shared by the /iclock routes. Devices expect short text/plain replies; anything that
 * isn't 200 makes them keep their data and try again later, which is what we want on errors.
 */

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const HEADERS = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" };
/** Calls from one IP that name no admitted device: slows down guessing serial numbers. */
const REJECTED_PER_IP = { name: "iclock:rejected", limit: 60, windowSeconds: 15 * 60 };

export function deviceCall(request: NextRequest): DeviceCall {
  return { serial: request.nextUrl.searchParams.get("SN"), ip: metaFromHeaders(request.headers).ip };
}

export async function readBody(request: NextRequest): Promise<string | null> {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;
  const body = await request.text();
  return body.length > MAX_BODY_BYTES ? null : body;
}

const text = (body: string, status = 200) => new Response(body, { status, headers: HEADERS });

/** Run a device call: its reply, "403" for a device we don't admit, "500" (device retries) on errors. */
export async function respond(request: NextRequest, run: () => Promise<string | null>): Promise<Response> {
  try {
    const reply = await run();
    if (reply !== null) return text(reply);
    const ip = metaFromHeaders(request.headers).ip ?? "unknown";
    const limited = !(await hit(REJECTED_PER_IP, ip)).allowed;
    return text(limited ? "Too many requests" : "Device not registered", limited ? 429 : 403);
  } catch (error) {
    logger.error("iclock error", { path: request.nextUrl.pathname, error });
    return text("Error", 500);
  }
}

export const tooLarge = () => text("Too large", 413);
