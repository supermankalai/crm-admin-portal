import "server-only";
import { planLeadAutomation } from "@/domain/lead-automation";
import { isOpenStage, type LeadStage } from "@/domain/marketing";
import type { Tx } from "@/server/db/context";
import { hasPermission } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { leadConsentSource, type LeadConsentSource } from "../whatsapp/consent";
import { leadAutomationFacts, leadAutomationSettings } from "../whatsapp/lead-automation";

/**
 * The lead page's "Coming up by itself" panel (docs/superpowers/specs/2026-12-29-lead-follow-ups-part-2-design.md,
 * "Where it shows"): the WhatsApp agreement, what the planner will do next, why nothing goes, and Stop / Turn back on.
 * It asks the same planning function the jobs worker uses, so the panel and the worker never disagree.
 */
export type LeadAutomationView = {
  agreement: { at: Date; source: LeadConsentSource; by: string | null } | null;
  /** Ticked on the join page before the wording covered trial messages: membership messages only. */
  oldTickOnly: boolean;
  blocked: string | null;
  stopped: { at: Date; by: string | null } | null;
  /** A member's guest: the enquiry messages never start (the member sent the invite). */
  guest: boolean;
  upcoming: { at: Date; label: string }[];
  canStop: boolean;
  canResume: boolean;
};

export async function leadAutomationView(tx: Tx, ctx: TenantContext, leadId: string): Promise<LeadAutomationView> {
  const lead = await tx.lead.findFirstOrThrow({
    where: { id: leadId, gymId: ctx.gym.id },
    select: { stage: true, whatsappUpdates: true, whatsappUpdatesAt: true, whatsappUpdatesSource: true, whatsappUpdatesById: true, autoOffAt: true, autoOffById: true, autoEndReason: true },
  });
  const now = new Date();
  const facts = (await leadAutomationFacts(tx, ctx.gym.id, [leadId], now)).get(leadId)!;
  const settings = await leadAutomationSettings(tx, ctx.gym.id);
  const plan = planLeadAutomation(facts, settings, now, ctx.gym.timezone);
  const ids = [lead.whatsappUpdatesById, lead.autoOffById].filter((x): x is string => !!x);
  const staff = ids.length ? await tx.staffMember.findMany({ where: { id: { in: ids } }, select: { id: true, user: { select: { name: true } } } }) : [];
  const name = (id: string | null) => (id ? (staff.find((s) => s.id === id)?.user.name ?? null) : null);
  const manage = hasPermission(ctx, "leads.manage") && ctx.access.writable;
  return {
    agreement: lead.whatsappUpdatesAt ? { at: lead.whatsappUpdatesAt, source: leadConsentSource(lead.whatsappUpdatesSource), by: name(lead.whatsappUpdatesById) } : null,
    oldTickOnly: lead.whatsappUpdates && !lead.whatsappUpdatesAt,
    blocked: plan.blocked,
    stopped: lead.autoOffAt ? { at: lead.autoOffAt, by: name(lead.autoOffById) } : null,
    guest: lead.autoEndReason === "GUEST_PASS",
    upcoming: plan.upcoming,
    // A guest's enquiry messages never start (the member sent the invite), so there's nothing to stop.
    canStop: manage && !lead.autoOffAt && isOpenStage(lead.stage as LeadStage) && lead.autoEndReason !== "GUEST_PASS",
    canResume: manage && !!lead.autoOffAt,
  };
}
