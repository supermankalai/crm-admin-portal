import "server-only";
import type { LeadActivityKind, LeadStage } from "@/domain/marketing";
import { OPEN_STAGES } from "@/domain/marketing";
import { normalisePhone } from "@/domain/phone";
import { decryptOptional, encryptOptional } from "@/server/crypto";
import type { Tx } from "@/server/db/context";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import type { TenantContext } from "@/server/tenant/types";

/** Shared pieces of the marketing module (docs/MARKETING.md). */

export function marketingAvailable(ctx: TenantContext): boolean {
  return !!ctx.plan?.features.marketing;
}

export function assertMarketing(ctx: TenantContext): void {
  if (!marketingAvailable(ctx)) throw new ForbiddenError("Marketing isn't included in your plan.");
}

/** Prisma filter for leads still being worked on. */
export const OPEN = { in: [...OPEN_STAGES] as LeadStage[] };

export function leadCrypto(gymId: string, leadId: string) {
  const c = (field: string) => ({ gymId, model: "Lead", field, recordId: leadId });
  return {
    encPhone: (phone: string) => encryptOptional(phone, c("phone"))!,
    decPhone: (stored: string) => decryptOptional(stored, c("phone")) ?? "",
    encNote: (note: string | null) => encryptOptional(note, c("note")),
    decNote: (stored: string | null) => decryptOptional(stored, c("note")),
  };
}

/**
 * Add a history entry. createMany on purpose: a fingerprint punch (device context) may add history
 * but not read it back, and create() reads the new row back (RETURNING).
 */
export async function addActivity(
  tx: Tx,
  gymId: string,
  leadId: string,
  kind: LeadActivityKind,
  opts: { automatic?: boolean; staffId?: string | null; body?: string | null; data?: Record<string, unknown> } = {}
) {
  await tx.leadActivity.createMany({
    data: [{ gymId, leadId, kind, automatic: opts.automatic ?? false, staffId: opts.automatic ? null : (opts.staffId ?? null), body: opts.body ?? null, data: (opts.data as object | undefined) ?? undefined }],
  });
}

export async function findLead(tx: Tx, leadId: string) {
  const lead = await tx.lead.findFirst({ where: { id: leadId } });
  if (!lead) throw new NotFoundError("Lead not found.");
  return lead;
}

/** Non-deleted members with this phone (at most two: enough to know whether it's unambiguous). */
export function membersWithPhone(tx: Tx, blindIndex: string) {
  return tx.member.findMany({ where: { phoneBlindIndex: blindIndex, deletedAt: null }, select: { id: true, memberNumber: true, firstName: true, lastName: true, prospect: true }, take: 5, orderBy: { memberNumber: "asc" } });
}

/** wa.me link for a phone number (opens a WhatsApp chat in the browser or app; no API, no cost). */
export function whatsappUrl(phone: string): string | null {
  const n = normalisePhone(phone);
  return n ? `https://wa.me/${n.slice(1)}` : null;
}

export const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();

/** A follow-up must not be in the past (a few minutes' grace for a slow form). */
export function assertDueAhead(dueAt: Date): void {
  if (dueAt.getTime() < Date.now() - 5 * 60_000) throw new ValidationError("Choose a time that hasn't passed.", { dueAt: ["Choose a time that hasn't passed"] });
}
