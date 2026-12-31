import "server-only";
import { applyPayment, canVoid, validateRefund } from "@/domain/billing";
import { addDays, toDateString } from "@/domain/dates";
import { invoiceTotals } from "@/domain/money";
import type { Tx } from "@/server/db/context";
import { recordAudit } from "@/server/audit/tenant-audit";
import { NotFoundError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { todayFor } from "../members/shared";
import { billingRule, mapRefundGuard } from "./shared";
import { cancelPurchaseOfInvoice } from "../pt/packages";
import { onInvoiceVoided } from "../marketing/tracking";
import { cancelQueued, queuePayment, reminderKeys } from "../whatsapp/queue";
import { undoExtensionOfInvoice } from "../members/extend";

/** Record a payment against an open invoice. The invoice row is locked, so concurrent payments can't overpay. */
export async function recordPayment(
  ctx: TenantContext,
  input: { invoiceId: string; amount: number; method: "CASH" | "CARD" | "TRANSFER"; reference: string | null },
  meta: RequestMeta
) {
  assertCan(ctx, "payments.record");
  if (!ctx.staffId) throw new ValidationError("Only staff can record payments.");
  const staffId = ctx.staffId;
  return inTenant(ctx, async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Invoice" WHERE id = ${input.invoiceId} AND "deletedAt" IS NULL FOR UPDATE`;
    if (!locked.length) throw new NotFoundError("Invoice not found.");
    const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: input.invoiceId } });
    const applied = billingRule(() =>
      applyPayment({ totalMinor: invoice.totalMinor, amountPaidMinor: invoice.amountPaidMinor, status: invoice.status, dueDate: toDateString(invoice.dueDate) }, input.amount)
    );
    const payment = await tx.payment.create({
      data: {
        gymId: ctx.gym.id,
        memberId: invoice.memberId,
        invoiceId: invoice.id,
        amountMinor: input.amount,
        currency: invoice.currency,
        method: input.method,
        reference: input.reference,
        receivedAt: new Date(),
        recordedById: staffId,
      },
      select: { id: true },
    });
    await tx.invoice.update({
      where: { id: invoice.id },
      data: { amountPaidMinor: applied.amountPaidMinor, status: applied.status, paidAt: applied.fullyPaid ? new Date() : null },
      select: { id: true },
    });
    await recordAudit(tx, ctx, { action: "payment.record", entityType: "Payment", entityId: payment.id, changes: { amountMinor: input.amount, method: input.method, invoiceId: invoice.id, invoicePaid: applied.fullyPaid } }, meta);
    await queuePayment(tx, ctx.gym.id, { paymentId: payment.id, memberId: invoice.memberId, amountMinor: input.amount, currency: invoice.currency, receivedAt: new Date(), timeZone: ctx.gym.timezone });
    return { paymentId: payment.id, ...applied };
  });
}

/**
 * Refund all or part of a payment. Optionally cancel the membership it paid for — in the same
 * transaction, so money and membership status never disagree. The DB trigger enforce_refund_total
 * re-checks the limit and updates Payment.status.
 */
export async function refundPayment(
  ctx: TenantContext,
  input: { paymentId: string; amount: number; reason: string; cancelMembership: boolean },
  meta: RequestMeta
) {
  assertCan(ctx, "payments.refund");
  if (!ctx.staffId) throw new ValidationError("Only staff can issue refunds.");
  const staffId = ctx.staffId;
  const today = todayFor(ctx);
  try {
    return await inTenant(ctx, async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Payment" WHERE id = ${input.paymentId} AND "deletedAt" IS NULL FOR UPDATE`;
      if (!locked.length) throw new NotFoundError("Payment not found.");
      const payment = await tx.payment.findUniqueOrThrow({
        where: { id: input.paymentId },
        include: { refunds: { select: { amountMinor: true } }, invoice: { select: { id: true, membershipId: true } } },
      });
      const refunded = payment.refunds.reduce((s, r) => s + r.amountMinor, 0);
      const outcome = billingRule(() => validateRefund(payment, refunded, input.amount));

      const refund = await tx.refund.create({
        data: { gymId: ctx.gym.id, paymentId: payment.id, amountMinor: input.amount, reason: input.reason, refundedAt: new Date(), recordedById: staffId },
        select: { id: true },
      });

      let cancelledMembershipId: string | null = null;
      const membershipId = payment.invoice?.membershipId;
      // Refunding an Extend bill takes the extra time back instead of cancelling the membership.
      const undone = input.cancelMembership && membershipId && payment.invoice ? await undoExtensionOfInvoice(tx, ctx, payment.invoice.id, `Refunded: ${input.reason}`, meta) : null;
      if (input.cancelMembership && membershipId && !undone) {
        const m = await tx.membership.findUnique({ where: { id: membershipId }, select: { id: true, status: true, startDate: true, endDate: true } });
        if (m && m.status !== "CANCELLED") {
          const start = toDateString(m.startDate);
          const end = toDateString(m.endDate);
          const newEnd = start > today ? start : end < today ? end : today;
          await tx.membership.update({
            where: { id: m.id },
            data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: `Refunded: ${input.reason}`, endDate: new Date(`${newEnd}T00:00:00Z`) },
            select: { id: true },
          });
          await recordAudit(tx, ctx, { action: "membership.cancel", entityType: "Membership", entityId: m.id, changes: { viaRefund: refund.id, endDate: { from: end, to: newEnd } } }, meta);
          cancelledMembershipId = m.id;
        }
      }
      // WhatsApp: a "payment received" still waiting is wrong once the money went back in full.
      if (refunded + input.amount >= payment.amountMinor) await cancelQueued(tx, ctx.gym.id, { dedupePrefix: `payment:${payment.id}` }, "refunded");
      if (cancelledMembershipId) await cancelQueued(tx, ctx.gym.id, { dedupePrefix: reminderKeys(cancelledMembershipId) }, "cancelled");
      // A refunded PT package is cancelled the same way ("cancel what it paid for").
      const cancelledPackage = input.cancelMembership && payment.invoice ? await cancelPurchaseOfInvoice(tx, ctx, payment.invoice.id, `Refunded: ${input.reason}`, meta) : null;
      await recordAudit(tx, ctx, { action: "payment.refund", entityType: "Payment", entityId: payment.id, changes: { refundId: refund.id, amountMinor: input.amount, status: outcome.status, cancelledMembershipId, cancelledPtPackageId: cancelledPackage?.purchaseId ?? null } }, meta);
      return { refundId: refund.id, ...outcome, cancelledMembershipId, cancelledPtPackageId: cancelledPackage?.purchaseId ?? null };
    });
  } catch (error) {
    mapRefundGuard(error);
  }
}

/** Void an unpaid invoice (e.g. sold by mistake). The unpaid membership or PT package it created is cancelled with it. */
export async function voidInvoice(ctx: TenantContext, invoiceId: string, reason: string, meta: RequestMeta) {
  assertCan(ctx, "payments.refund");
  return inTenant(ctx, async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Invoice" WHERE id = ${invoiceId} AND "deletedAt" IS NULL FOR UPDATE`;
    if (!locked.length) throw new NotFoundError("Invoice not found.");
    const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { id: true, status: true, amountPaidMinor: true, membershipId: true, description: true } });
    if (!canVoid(invoice)) throw new ValidationError(invoice.amountPaidMinor > 0 ? "Invoices with payments can't be voided — refund the payment instead." : "Only open invoices can be voided.");
    await tx.invoice.update({ where: { id: invoiceId }, data: { status: "VOID" }, select: { id: true } });
    // Fee invoices hang off a membership too; voiding one only drops the fee.
    const isFee = ["Cancellation fee", "Transfer fee"].some((p) => invoice.description?.startsWith(p));
    // An Extend bill: voiding it takes the extra time back; the membership stays.
    const undone = invoice.membershipId && !isFee ? await undoExtensionOfInvoice(tx, ctx, invoiceId, `Invoice voided: ${reason}`, meta) : null;
    const isMembershipSale = invoice.membershipId && !isFee && !undone;
    if (isMembershipSale) {
      await tx.membership.update({
        where: { id: invoice.membershipId! },
        data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: `Invoice voided: ${reason}` },
        select: { id: true },
      });
    }
    if (isMembershipSale) {
      await onInvoiceVoided(tx, ctx, invoiceId);
      await cancelQueued(tx, ctx.gym.id, { dedupePrefix: reminderKeys(invoice.membershipId!) }, "voided");
    }
    const cancelledPackage = await cancelPurchaseOfInvoice(tx, ctx, invoiceId, `Invoice voided: ${reason}`, meta);
    await recordAudit(tx, ctx, { action: "invoice.void", entityType: "Invoice", entityId: invoiceId, changes: { reason, cancelledMembership: isMembershipSale ? invoice.membershipId : null, ...(undone ? { undoneExtension: undone.membershipId } : {}), cancelledPtPackage: cancelledPackage?.purchaseId ?? null } }, meta);
  });
}

/** Invoice a membership cancellation fee (called inside the cancellation transaction). */
export async function invoiceCancellationFee(
  tx: Tx,
  ctx: TenantContext,
  args: { memberId: string; membershipId: string; planName: string; feeMinor: number; number: number }
) {
  const totals = invoiceTotals(args.feeMinor, ctx.gym.taxRateBps);
  return tx.invoice.create({
    data: {
      gymId: ctx.gym.id,
      number: args.number,
      description: `Cancellation fee — ${args.planName}`,
      memberId: args.memberId,
      membershipId: args.membershipId,
      currency: ctx.gym.currency,
      ...totals,
      issuedAt: new Date(),
      dueDate: new Date(`${addDays(todayFor(ctx), 7)}T00:00:00Z`),
    },
    select: { id: true, number: true },
  });
}
