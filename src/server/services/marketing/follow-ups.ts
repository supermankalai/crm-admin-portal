import "server-only";
import type { DateString } from "@/domain/dates";
import { CALL_OUTCOME_LABELS, OUTCOME_NOTES, outcomesFor, type CallOutcome } from "@/domain/follow-ups";
import { isOpenStage, LEAD_STAGE_LABELS, type LeadStage } from "@/domain/marketing";
import type { CallOutcomeInput } from "@/lib/validation/marketing";
import { recordAudit } from "@/server/audit/tenant-audit";
import { ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { localDueDate, markLostInTx, setFollowUpInTx } from "./leads";
import { addActivity, assertDueAhead, assertMarketing, findLead } from "./shared";
import { bookTrialInTx } from "./trial";

/**
 * Lead follow-ups on the phone (docs/superpowers/specs/2026-12-27-lead-follow-ups-design.md):
 * what happened on a call and when to call next, saved all at once; the list of who to call.
 */

const ASKS_FOR_NEXT_CALL: readonly CallOutcome[] = ["TALKED", "NO_ANSWER", "BUSY"];

/**
 * Save a call's outcome in one transaction, through the same steps as Mark as lost, Book trial
 * and Set follow-up: if any step refuses (a trial for someone who is already a member, say), the
 * lead stays exactly as it was.
 */
export async function recordCallOutcome(
  ctx: TenantContext,
  input: { leadId: string } & CallOutcomeInput,
  meta: RequestMeta
): Promise<{ outcome: CallOutcome; nextFollowUpAt: Date | null; trialStartDate: DateString | null; lost: boolean }> {
  assertCan(ctx, "leads.manage");
  assertMarketing(ctx);
  assertWritable(ctx);
  const { outcome } = input;
  let dueAt: Date | null = null;
  if (ASKS_FOR_NEXT_CALL.includes(outcome)) {
    if (!input.dueAt) throw new ValidationError("Choose when to call next", { dueAt: ["Choose when to call next"] });
    dueAt = localDueDate(ctx, input.dueAt);
    assertDueAhead(dueAt);
  }
  if (outcome === "TRIAL" && !input.trialDate) throw new ValidationError("Choose the trial day", { trialDate: ["Choose the trial day"] });

  return inTenant(ctx, async (tx) => {
    // One save at a time per lead (the same lock a trial booking takes; it is re-entrant).
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lead:${input.leadId}`}))`;
    const lead = await findLead(tx, input.leadId);
    if (!isOpenStage(lead.stage)) throw new ValidationError("Follow-ups are for open leads.");
    if (!outcomesFor(lead.stage).includes(outcome)) throw new ValidationError("This lead already has a trial. Change it on the web.");

    let stage: LeadStage = lead.stage;
    let trialStartDate: DateString | null = null;
    if (outcome === "NOT_INTERESTED") {
      await markLostInTx(tx, ctx, lead, { reason: "NOT_INTERESTED", note: input.note }, meta);
      stage = "LOST";
    } else if (outcome === "TRIAL") {
      await bookTrialInTx(tx, ctx, { leadId: lead.id, startDate: input.trialDate!, managerOverride: false }, meta);
      stage = "TRIAL_BOOKED";
      trialStartDate = input.trialDate;
    } else {
      // Someone answered: a New lead is now Contacted.
      if (lead.stage === "NEW" && (outcome === "TALKED" || outcome === "BUSY")) {
        stage = "CONTACTED";
        await tx.lead.update({ where: { id: lead.id }, data: { stage }, select: { id: true } });
        await addActivity(tx, ctx.gym.id, lead.id, "STAGE_CHANGED", { staffId: ctx.staffId, body: `${LEAD_STAGE_LABELS.NEW} → ${LEAD_STAGE_LABELS.CONTACTED}` });
      }
      await setFollowUpInTx(tx, ctx, lead.id, dueAt!, input.note ?? OUTCOME_NOTES[outcome as keyof typeof OUTCOME_NOTES], meta);
    }

    const label = CALL_OUTCOME_LABELS[outcome];
    await addActivity(tx, ctx.gym.id, lead.id, input.fromCall ? "CALL" : "NOTE", { staffId: ctx.staffId, body: input.note ? `${label}: ${input.note}` : label, data: { outcome } });
    await recordAudit(tx, ctx, { action: "lead.call_outcome", entityType: "Lead", entityId: lead.id, changes: { outcome, from: lead.stage, to: stage } }, meta);
    return { outcome, nextFollowUpAt: dueAt, trialStartDate, lost: stage === "LOST" };
  });
}
