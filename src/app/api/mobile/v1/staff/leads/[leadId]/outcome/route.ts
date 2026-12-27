import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { recordCallOutcome } from "@/server/services/marketing/follow-ups";

/** One transaction: the outcome, the next follow-up, a trial booking or Lost, and the history entry. */
export const POST = mobileRoute(api.staffLeadOutcome, async ({ auth, params, body, meta }) => {
  const r = await recordCallOutcome(auth.staff, { ...body, leadId: params.leadId }, meta);
  return { ...r, nextFollowUpAt: r.nextFollowUpAt?.toISOString() ?? null };
});
