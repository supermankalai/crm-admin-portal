import "server-only";
import type { WaConsentInput } from "@/lib/validation/whatsapp";
import { recordAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { assertMarketing } from "../marketing/shared";
import { assertMemberVisible } from "../members/shared";
import { cancelQueued } from "./queue";

/**
 * Whether a client agreed to WhatsApp messages from the gym (Meta requires it).
 * docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md, "Consent".
 */

/** Switch one member on or off (staff). Off cancels anything still waiting for them. */
export async function applyConsent(tx: Tx, gymId: string, memberId: string, optIn: boolean, staffId: string | null): Promise<void> {
  const now = new Date();
  if (optIn) {
    await tx.member.update({
      where: { id: memberId },
      data: { whatsappOptIn: true, whatsappOptInAt: now, whatsappOptInById: staffId, whatsappOptInSource: "STAFF", whatsappOptOutAt: null, whatsappOptOutSource: null },
      select: { id: true },
    });
  } else {
    await tx.member.update({ where: { id: memberId }, data: { whatsappOptIn: false, whatsappOptOutAt: now, whatsappOptOutSource: "STAFF" }, select: { id: true } });
    await cancelQueued(tx, gymId, { memberId }, "opted_out");
  }
}

export async function setConsent(ctx: TenantContext, input: WaConsentInput): Promise<void> {
  assertCan(ctx, "members.edit");
  assertWritable(ctx);
  await inTenant(ctx, async (tx) => {
    await assertMemberVisible(tx, ctx, input.memberId);
    await applyConsent(tx, ctx.gym.id, input.memberId, input.optIn, ctx.staffId ?? null);
    await recordAudit(tx, ctx, { action: "whatsapp.consent", entityType: "Member", entityId: input.memberId, changes: { optIn: input.optIn } });
  });
}

/** "Mark all current members as agreed": the owner confirms they have the clients' agreement. People who said STOP stay off. */
export async function bulkConsent(ctx: TenantContext, confirm: true): Promise<{ updated: number }> {
  assertCan(ctx, "marketing.manage");
  assertMarketing(ctx);
  assertWritable(ctx);
  void confirm;
  return inTenant(ctx, async (tx) => {
    const r = await tx.member.updateMany({
      where: { deletedAt: null, prospect: false, whatsappOptIn: false, whatsappOptOutAt: null },
      data: { whatsappOptIn: true, whatsappOptInAt: new Date(), whatsappOptInById: ctx.staffId ?? null, whatsappOptInSource: "BULK" },
    });
    await recordAudit(tx, ctx, { action: "whatsapp.bulk_consent", entityType: "Gym", entityId: ctx.gym.id, changes: { members: r.count } });
    return { updated: r.count };
  });
}

/**
 * A lead's WhatsApp agreement (join page, staff tick or Meta form), carried to their member record with
 * where it came from (never over a STOP or staff opt-out).
 */
export type LeadConsentSource = "JOIN_FORM" | "STAFF" | "META_FORM" | "GUEST_PASS";

/** Where a lead's agreement came from; an old join-page tick (before sources were kept) is JOIN_FORM. */
export function leadConsentSource(source: string | null): LeadConsentSource {
  return source === "STAFF" || source === "META_FORM" || source === "GUEST_PASS" ? source : "JOIN_FORM";
}

export async function optInFromLead(tx: Tx, memberId: string, source: LeadConsentSource): Promise<void> {
  await tx.member.updateMany({
    where: { id: memberId, whatsappOptIn: false, whatsappOptOutAt: null },
    data: { whatsappOptIn: true, whatsappOptInAt: new Date(), whatsappOptInById: null, whatsappOptInSource: source },
  });
}
