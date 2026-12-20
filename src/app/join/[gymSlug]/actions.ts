"use server";

import { z } from "zod";
import { joinFormSchema } from "@/lib/validation/marketing";
import { toActionError, type ActionResult } from "@/server/actions/gym-action";
import { ValidationError } from "@/server/errors";
import { RateLimitError } from "@/server/security/rate-limit";
import { getRequestMeta } from "@/server/security/request-meta";
import { submitJoinForm } from "@/server/services/marketing/join-form";

/** The public join form (no sign-in). Every accepted submission answers the same way. */
export async function submitJoinFormAction(slug: string, raw: unknown): Promise<ActionResult> {
  try {
    const parsed = joinFormSchema.safeParse(raw);
    if (!parsed.success) throw new ValidationError("Please check the highlighted fields.", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
    await submitJoinForm(String(slug), parsed.data, await getRequestMeta());
    return { ok: true, data: undefined };
  } catch (error) {
    if (error instanceof RateLimitError) return { ok: false, code: "rate_limited", error: "Too many tries. Please call or visit the gym instead." };
    return toActionError(error);
  }
}
