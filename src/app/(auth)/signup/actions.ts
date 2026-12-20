"use server";

import { CredentialsSignin } from "next-auth";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { completeSignupExistingUserSchema, completeSignupNewUserSchema, resendConfirmationSchema, trialRequestExistingUserSchema, trialRequestNewUserSchema } from "@/lib/validation/signup";
import { signIn } from "@/server/auth";
import { getSessionUser } from "@/server/auth/session";
import { toActionError, type ActionResult } from "@/server/actions/gym-action";
import { ValidationError } from "@/server/errors";
import { enforce, RATE_LIMITS, RateLimitError } from "@/server/security/rate-limit";
import { getRequestMeta } from "@/server/security/request-meta";
import { completeSignupExistingUser, completeSignupNewOwner, confirmTrialRequest, getSignupLink, requestTrial, resendConfirmation } from "@/server/services/signup";

function parse<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new ValidationError("Please check the highlighted fields.", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  return parsed.data;
}

async function limitPerIp(ip: string | null | undefined) {
  try {
    await enforce([[RATE_LIMITS.signupPerIp, ip ?? "unknown"]]);
    return null;
  } catch (error) {
    if (error instanceof RateLimitError) return { ok: false as const, code: "rate_limited", error: "Too many requests from this network. Please try again in an hour." };
    throw error;
  }
}

/**
 * Ask for a free trial. Nothing is created until a platform admin approves the request. A
 * signed-out requester first confirms their email (needsConfirmation); then the team reviews it
 * and the requester gets a link to finish setting up (completeSignupAction).
 */
export async function requestTrialAction(raw: unknown): Promise<ActionResult<{ email: string; requestId: string; needsConfirmation: boolean }>> {
  try {
    const meta = await getRequestMeta();
    const limited = await limitPerIp(meta.ip);
    if (limited) return limited;
    const user = await getSessionUser();
    if (user) {
      const { ownerName, phone, ...gym } = parse(trialRequestExistingUserSchema, raw);
      return { ok: true, data: await requestTrial(gym, { userId: user.id, requester: { ownerName, phone } }, meta) };
    }
    const { ownerName, email, phone, ...gym } = parse(trialRequestNewUserSchema, raw);
    return { ok: true, data: await requestTrial(gym, { requester: { ownerName, email, phone } }, meta) };
  } catch (error) {
    return toActionError(error);
  }
}

/** "Didn't get the email?" on the request-sent screen (rate-limited, and at most 5 sends per request). */
export async function resendConfirmationAction(raw: unknown): Promise<ActionResult<{ email: string }>> {
  try {
    const meta = await getRequestMeta();
    const limited = await limitPerIp(meta.ip);
    if (limited) return limited;
    const { requestId } = parse(resendConfirmationSchema, raw);
    return { ok: true, data: await resendConfirmation(requestId) };
  } catch (error) {
    return toActionError(error);
  }
}

/**
 * The requester confirms their email (a button on the confirmation page, not the link itself:
 * mail scanners open links, and mustn't confirm on someone's behalf).
 */
export async function confirmTrialRequestAction(token: string): Promise<ActionResult<{ gymName: string; email: string }>> {
  try {
    const meta = await getRequestMeta();
    const limited = await limitPerIp(meta.ip);
    if (limited) return limited;
    return { ok: true, data: await confirmTrialRequest(String(token), meta) };
  } catch (error) {
    return toActionError(error);
  }
}

/**
 * Follow the approved sign-up link: create the owner account (or use the signed-in requester's),
 * the gym and its 14-day trial, then go to the new gym.
 */
export async function completeSignupAction(raw: unknown): Promise<ActionResult> {
  try {
    const meta = await getRequestMeta();
    const limited = await limitPerIp(meta.ip);
    if (limited) return limited;
    const user = await getSessionUser();
    if (user) {
      const { token } = parse(completeSignupExistingUserSchema, raw);
      const r = await completeSignupExistingUser(user.id, token, meta);
      redirect(`/g/${r!.slug}/dashboard`);
    }
    const { token, ownerName, password } = parse(completeSignupNewUserSchema, raw);
    const link = await getSignupLink(token);
    if (!link) throw new ValidationError("This sign-up link isn't valid any more. It may have been used already or expired.");
    const r = await completeSignupNewOwner(token, { ownerName, password }, meta);
    try {
      await signIn("credentials", { email: link.email, password, redirectTo: `/g/${r!.slug}/dashboard` });
    } catch (error) {
      // The gym exists; if automatic sign-in is refused (e.g. rate limited), let them sign in.
      if (error instanceof CredentialsSignin) redirect(`/login?callbackUrl=/g/${r!.slug}/dashboard`);
      throw error;
    }
    return { ok: true, data: undefined };
  } catch (error) {
    unstable_rethrow(error);
    return toActionError(error);
  }
}
