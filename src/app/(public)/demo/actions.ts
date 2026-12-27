"use server";

import { z } from "zod";
import { demoRequestSchema } from "@/lib/validation/demo";
import { toActionError, type ActionResult } from "@/server/actions/gym-action";
import { ValidationError } from "@/server/errors";
import { enforce, RATE_LIMITS, RateLimitError } from "@/server/security/rate-limit";
import { getRequestMeta } from "@/server/security/request-meta";
import { createDemoRequest } from "@/server/services/demo-requests";

/** Book a demo (public): saves the request and tells the team. Limited per network. */
export async function requestDemoAction(raw: unknown): Promise<ActionResult<{ email: string }>> {
  try {
    const meta = await getRequestMeta();
    try {
      await enforce([[RATE_LIMITS.demoPerIp, meta.ip ?? "unknown"]]);
    } catch (error) {
      if (error instanceof RateLimitError) return { ok: false, code: "rate_limited", error: "Too many requests from this network. Please try again in an hour." };
      throw error;
    }
    const parsed = demoRequestSchema.safeParse(raw);
    if (!parsed.success) throw new ValidationError("Please check the highlighted fields.", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
    await createDemoRequest(parsed.data, meta);
    return { ok: true, data: { email: parsed.data.email } };
  } catch (error) {
    return toActionError(error);
  }
}
