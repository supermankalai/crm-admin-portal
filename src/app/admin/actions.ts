"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { planUpdateSchema, subscriptionChangeSchema, supportStartSchema } from "@/lib/validation/platform";
import { demoStatusSchema } from "@/lib/validation/demo";
import { trialDecisionSchema, trialNoteSchema } from "@/lib/validation/signup";
import { platformAction } from "@/server/actions/platform-action";
import { getBillingProvider, type RequestedChange } from "@/server/billing";
import { expireDueSubscriptions, updatePlan } from "@/server/platform/services";
import { getRequestMeta } from "@/server/security/request-meta";
import { setDemoRequestStatus } from "@/server/services/demo-requests";
import { approveTrialRequest, rejectTrialRequest, saveTrialNote } from "@/server/services/signup";
import { clearSupportCookie, readSupportCookie, setSupportCookie } from "@/server/support/cookie";
import { endSupportSession, startSupportSession } from "@/server/support/sessions";

export const changeSubscriptionAction = platformAction(subscriptionChangeSchema, async (admin, input) => {
  const { gymId, ...change } = input;
  const result = await getBillingProvider().changeSubscription({
    actorUserId: admin.id,
    gymId,
    change: change as RequestedChange,
    meta: await getRequestMeta(),
  });
  revalidatePath(`/admin/gyms/${gymId}`);
  revalidatePath("/admin/gyms");
  return { ...result, currentPeriodEnd: result.currentPeriodEnd.toISOString() };
});

export const updatePlanAction = platformAction(planUpdateSchema, async (admin, input) => {
  await updatePlan(admin.id, input, await getRequestMeta());
  revalidatePath("/admin/plans");
  return { code: input.code };
});

export const runExpiryAction = platformAction(z.object({}), async (admin) => {
  const expired = await expireDueSubscriptions(admin.id);
  revalidatePath("/admin");
  revalidatePath("/admin/gyms");
  return { expired };
});

export const startSupportAction = platformAction(supportStartSchema, async (admin, input) => {
  const { sessionId, slug } = await startSupportSession(admin.id, input.gymId, input.reason, await getRequestMeta());
  await setSupportCookie(sessionId);
  redirect(`/g/${slug}/dashboard`);
});

export const endSupportAction = platformAction(z.object({ sessionId: z.string().min(1).max(64).optional() }), async (admin, input) => {
  const sessionId = input.sessionId ?? (await readSupportCookie());
  const ended = sessionId ? await endSupportSession(admin.id, sessionId, await getRequestMeta()) : null;
  if (!input.sessionId || input.sessionId === (await readSupportCookie())) await clearSupportCookie();
  revalidatePath("/admin/support");
  if (!input.sessionId) redirect(ended ? `/admin/gyms/${ended.gymId}` : "/admin");
  return { ended: !!ended };
});

/** Approve a trial request (or send a fresh link): emails the requester a single-use sign-up link. */
export const approveTrialRequestAction = platformAction(trialDecisionSchema, async (admin, input) => {
  const r = await approveTrialRequest(admin.id, input.requestId, await getRequestMeta());
  revalidatePath("/admin/trial-requests", "layout");
  revalidatePath("/admin", "layout");
  return { link: r.link, expiresAt: r.expiresAt.toISOString(), resend: r.resend, emailed: r.emailed, email: r.email };
});

export const rejectTrialRequestAction = platformAction(trialDecisionSchema, async (admin, input) => {
  const r = await rejectTrialRequest(admin.id, input.requestId, input.note, await getRequestMeta());
  revalidatePath("/admin/trial-requests", "layout");
  revalidatePath("/admin", "layout");
  return { rejected: true, emailed: r.emailed };
});

/** Private notes on a request (never emailed). */
export const saveTrialNoteAction = platformAction(trialNoteSchema, async (admin, input) => {
  const r = await saveTrialNote(admin.id, input.requestId, input.note, await getRequestMeta());
  revalidatePath(`/admin/trial-requests/${input.requestId}`);
  return r;
});

/** Mark a demo request contacted (after calling them), or back to new. */
export const setDemoRequestStatusAction = platformAction(demoStatusSchema, async (admin, input) => {
  const r = await setDemoRequestStatus(admin.id, input.requestId, input.status, await getRequestMeta());
  revalidatePath("/admin", "layout");
  return r;
});
