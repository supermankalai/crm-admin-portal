import "server-only";
import { toDateString, type DateString } from "@/domain/dates";
import type { OnlinePaymentSettings } from "@/generated/prisma/client";
import { AppError } from "@/server/errors";
import { logger } from "@/server/logger";
import { razorpay, type RzpPayment } from "@/server/razorpay/client";
import type { RequestMeta } from "@/server/security/request-meta";
import { inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { recordMembershipSale } from "../billing/sell";
import { todayFor } from "../members/shared";
import { onlinePayContext } from "./context";
import { notifyMemberPaid, notifyStaff } from "./notify";
import { secretCrypto } from "./settings";

/**
 * Turning a Razorpay payment into a membership, invoice and payment: exactly once (the purchase row
 * is locked), at the price shown when the member tapped Pay, whatever changed since (money received
 * always wins). Called from the payment page's signed reply, the webhook, the status poll, the jobs
 * worker and staff's Check now / Apply now.
 */

const SYSTEM_META: RequestMeta = { ip: null, userAgent: "razorpay" };

export type RazorpayKeySet = { keyId: string; keySecret: string; webhookSecret: string };

/** The key set a purchase was made with: the current keys, or the replaced ones kept aside. */
export function keysFor(gymId: string, s: Pick<OnlinePaymentSettings, "keyId" | "keySecretEnc" | "webhookSecretEnc" | "prevKeyId" | "prevKeySecretEnc" | "prevWebhookSecretEnc"> | null, keyId: string): RazorpayKeySet | null {
  if (!s || !keyId) return null;
  const c = secretCrypto(gymId);
  if (s.keyId === keyId && s.keySecretEnc) return { keyId, keySecret: c.decKey(s.keySecretEnc), webhookSecret: c.decHook(s.webhookSecretEnc) };
  if (s.prevKeyId === keyId && s.prevKeySecretEnc && s.prevWebhookSecretEnc) return { keyId, keySecret: c.decKey(s.prevKeySecretEnc), webhookSecret: c.decHook(s.prevWebhookSecretEnc) };
  return null;
}

/** The payment was received but couldn't be applied; staff were told and can apply it later. */
export class NotAppliedError extends AppError {
  constructor(message: string) {
    super(message, "online_payment_not_applied", 500);
  }
}

async function ownerContext(gymId: string): Promise<TenantContext> {
  const ctx = await onlinePayContext(gymId);
  if (!ctx) throw new AppError("Online payments aren't set up for this gym.", "online_pay_unavailable", 404);
  return ctx;
}

export type CompleteResult = { purchaseId: string; status: "PAID"; membershipId: string; startDate: DateString } | null;

export async function completePurchase(gymId: string, input: { orderId: string; payment: RzpPayment; verifiedBy: "checkout" | "webhook" | "reconcile" }): Promise<CompleteResult> {
  const ctx = await ownerContext(gymId);
  const { orderId, payment } = input;
  try {
    return await inTenant(ctx, async (tx) => {
      // One completion at a time per purchase; the others wait here, then see it PAID.
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "OnlinePlanPurchase" WHERE "gymId" = ${gymId} AND "orderId" = ${orderId} FOR UPDATE`;
      if (!locked.length) return null;
      const p = await tx.onlinePlanPurchase.findUniqueOrThrow({ where: { id: locked[0].id } });
      if (p.status === "PAID") {
        const m = await tx.membership.findUniqueOrThrow({ where: { id: p.membershipId! }, select: { startDate: true } });
        return { purchaseId: p.id, status: "PAID" as const, membershipId: p.membershipId!, startDate: toDateString(m.startDate) };
      }
      if (payment.order_id !== orderId) throw new NotAppliedError("The payment belongs to a different order.");
      if (payment.status !== "captured") throw new NotAppliedError(`The payment isn't captured yet (${payment.status}).`);
      if (payment.amount !== p.totalMinor || payment.currency !== p.currency) {
        throw new NotAppliedError(`Razorpay received ${payment.amount} ${payment.currency}, but the order was for ${p.totalMinor} ${p.currency}.`);
      }
      const member = await tx.member.findFirst({ where: { id: p.memberId }, select: { id: true, firstName: true, lastName: true, deletedAt: true } });
      if (!member || member.deletedAt) throw new NotAppliedError("The member was deleted after paying.");
      const plan = await tx.membershipPlan.findUniqueOrThrow({ where: { id: p.planId } });
      const today = todayFor(ctx);
      const snapshotStart = toDateString(p.startDate);
      const sale = await recordMembershipSale(
        tx,
        ctx,
        {
          memberId: member.id,
          plan: { ...plan, name: p.planName, durationDays: p.durationDays, classCredits: p.classCredits },
          startDate: snapshotStart < today ? today : snapshotStart,
          today,
          priced: { subtotalMinor: p.subtotalMinor, taxMinor: p.taxMinor, totalMinor: p.totalMinor },
          pay: { payNow: "full", amountMinor: null, method: "ONLINE", reference: payment.id, recordedById: null },
          isTest: p.testMode,
          shiftOverlap: true,
        },
        SYSTEM_META
      );
      const paymentRow = await tx.payment.findFirstOrThrow({ where: { invoiceId: sale.invoiceId }, select: { id: true } });
      const paidTwice = await tx.onlinePlanPurchase.count({ where: { memberId: p.memberId, status: "PAID", id: { not: p.id }, paidAt: { gt: new Date(Date.now() - 86_400_000) } } });
      await tx.onlinePlanPurchase.update({
        where: { id: p.id },
        data: { status: "PAID", paymentId: payment.id, paidAt: new Date(), membershipId: sale.membershipId, invoiceId: sale.invoiceId, paymentRecordId: paymentRow.id, applyError: null },
        select: { id: true },
      });
      const memberName = `${member.firstName} ${member.lastName}`.trim();
      await notifyMemberPaid(tx, p, sale.startDate);
      await notifyStaff(tx, p, p.status === "EXPIRED" ? "late" : paidTwice ? "paid_twice" : "renewed", memberName);
      return { purchaseId: p.id, status: "PAID" as const, membershipId: sale.membershipId, startDate: sale.startDate };
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "Unknown error";
    logger.error("online payment not applied", { gymId, orderId, error: message });
    // Keep the payment id, set it back to open with the reason, and tell staff (once per purchase).
    await inTenant(ctx, async (tx) => {
      const p = await tx.onlinePlanPurchase.findFirst({ where: { orderId } });
      if (!p || p.status === "PAID") return;
      await tx.onlinePlanPurchase.update({ where: { id: p.id }, data: { status: "CREATED", applyError: message, paymentId: payment.id }, select: { id: true } });
      const member = await tx.member.findFirst({ where: { id: p.memberId }, select: { firstName: true, lastName: true } });
      await notifyStaff(tx, p, "not_applied", member ? `${member.firstName} ${member.lastName}`.trim() : "A member");
    }).catch((e: unknown) => logger.error("could not record an unapplied online payment", { gymId, orderId, error: e instanceof Error ? e.message : "unknown" }));
    throw error instanceof NotAppliedError ? error : new NotAppliedError(message);
  }
}

/**
 * Ask Razorpay what happened to a purchase's order and act on it: a captured payment completes it,
 * an authorized one is captured first, and only failed attempts mark it FAILED. Uses the keys the
 * purchase was made with. Returns the purchase's status afterwards.
 */
export async function reconcilePurchase(gymId: string, purchaseId: string): Promise<string | null> {
  const ctx = await ownerContext(gymId);
  const { p, keys } = await inTenant(ctx, async (tx) => {
    const p = await tx.onlinePlanPurchase.findFirst({ where: { id: purchaseId } });
    const s = await tx.onlinePaymentSettings.findUnique({ where: { gymId } });
    return { p, keys: p ? keysFor(gymId, s, p.keyId) : null };
  });
  if (!p) return null;
  if (p.status === "PAID") return p.status;
  // Never report "still open" without asking Razorpay: the jobs worker would expire it.
  if (!keys) throw new AppError("The Razorpay keys this payment was made with have been removed, so it can't be checked. Look it up in your Razorpay dashboard.", "online_pay_keys_missing", 409);
  const api = razorpay(keys);
  const payments = await api.orderPayments(p.orderId);
  let done = payments.find((x) => x.status === "captured");
  if (!done) {
    const authorized = payments.find((x) => x.status === "authorized");
    if (authorized) done = await api.capture(authorized.id, authorized.amount, authorized.currency);
  }
  if (done) {
    await completePurchase(gymId, { orderId: p.orderId, payment: done, verifiedBy: "reconcile" });
    return "PAID";
  }
  const failed = payments.filter((x) => x.status === "failed");
  if (failed.length && payments.length === failed.length && p.status === "CREATED") {
    await markFailed(ctx, p.id, failed.at(-1)!.error_description ?? "The payment didn't go through.");
    return "FAILED";
  }
  return p.status;
}

export async function markFailed(ctx: TenantContext, purchaseId: string, reason: string) {
  await inTenant(ctx, (tx) =>
    tx.onlinePlanPurchase.updateMany({ where: { id: purchaseId, status: "CREATED", applyError: null }, data: { status: "FAILED", failureReason: reason.slice(0, 300) } })
  );
}
