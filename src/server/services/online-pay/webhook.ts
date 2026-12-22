import "server-only";
import { toDateString } from "@/domain/dates";
import { formatStartDay, paidMessage } from "@/domain/online-pay";
import { AppError, NotFoundError, UnauthenticatedError, ValidationError } from "@/server/errors";
import { razorpay, type RzpPayment } from "@/server/razorpay/client";
import { checkoutSignatureOk, webhookSignatureOk } from "@/server/razorpay/signature";
import { inTenant } from "@/server/tenant/guards";
import { completePurchase, keysFor, markFailed, NotAppliedError } from "./complete";
import { onlinePayContext } from "./context";
import { verifyPayLink } from "./link";

/**
 * Razorpay's webhook (one address per gym), the payment page the member app opens, and the page's
 * signed reply. Nothing is read from a webhook body before its signature checks out, and nothing is
 * written for a reply whose pay link or checkout signature doesn't.
 */

type WebhookBody = { event?: string; payload?: { payment?: { entity?: Partial<RzpPayment> } } };

const isPayment = (p: Partial<RzpPayment> | undefined): p is RzpPayment =>
  !!p && typeof p.id === "string" && typeof p.order_id === "string" && typeof p.amount === "number" && typeof p.currency === "string" && typeof p.status === "string";

export async function handleRazorpayWebhook(gymId: string, rawBody: string, signature: string | null): Promise<{ handled: "paid" | "failed" | "ignored" }> {
  const ctx = await onlinePayContext(gymId);
  if (!ctx) throw new NotFoundError("Not found.");
  const now = new Date();
  const s = await inTenant(ctx, (tx) => tx.onlinePaymentSettings.findUnique({ where: { gymId } }));
  const secrets = [
    s?.keyId ? keysFor(gymId, s, s.keyId)?.webhookSecret : null,
    s?.prevKeyId && (!s.prevRetireAt || s.prevRetireAt > now) ? keysFor(gymId, s, s.prevKeyId)?.webhookSecret : null,
  ].filter((x): x is string => !!x);
  if (!secrets.some((secret) => webhookSignatureOk(rawBody, signature, secret))) throw new UnauthenticatedError("Invalid webhook signature.", "invalid_signature");
  await inTenant(ctx, (tx) => tx.onlinePaymentSettings.update({ where: { gymId }, data: { lastWebhookAt: now }, select: { id: true } }));

  let body: WebhookBody;
  try {
    body = JSON.parse(rawBody) as WebhookBody;
  } catch {
    throw new AppError("Invalid body.", "invalid_body", 400);
  }
  const payment = body.payload?.payment?.entity;
  if (!isPayment(payment)) return { handled: "ignored" };
  const purchase = await inTenant(ctx, (tx) => tx.onlinePlanPurchase.findFirst({ where: { orderId: payment.order_id }, select: { id: true, keyId: true, status: true } }));
  if (!purchase) return { handled: "ignored" };

  switch (body.event) {
    case "payment.captured":
    case "order.paid":
    case "payment.authorized": {
      let done = payment;
      if (payment.status === "authorized") {
        const keys = keysFor(gymId, s, purchase.keyId);
        if (!keys) throw new NotAppliedError("The keys this payment was made with are gone.");
        done = await razorpay(keys).capture(payment.id, payment.amount, payment.currency);
      }
      if (done.status !== "captured") return { handled: "ignored" };
      await completePurchase(gymId, { orderId: payment.order_id, payment: done, verifiedBy: "webhook" });
      return { handled: "paid" };
    }
    case "payment.failed":
      await markFailed(ctx, purchase.id, payment.error_description ?? "The payment didn't go through.");
      return { handled: "failed" };
    default:
      return { handled: "ignored" };
  }
}

export type PayPage =
  | { kind: "expired" }
  | { kind: "paid"; planName: string; startDay: string }
  | { kind: "received"; planName: string }
  | { kind: "pay"; purchaseId: string; gymName: string; brandColor: string; planName: string; startDay: string; amountMinor: number; currency: string; keyId: string; orderId: string; memberName: string; testMode: boolean };

/** What the payment page shows, for a valid link only. Never includes a secret. */
export async function loadPayPage(purchaseId: string, params: URLSearchParams): Promise<PayPage> {
  const link = verifyPayLink(purchaseId, params);
  if (!link) return { kind: "expired" };
  const ctx = await onlinePayContext(link.gymId);
  if (!ctx) return { kind: "expired" };
  return inTenant(ctx, async (tx) => {
    const p = await tx.onlinePlanPurchase.findFirst({ where: { id: purchaseId, memberId: link.memberId } });
    if (!p) return { kind: "expired" as const };
    if (p.status === "PAID") {
      const m = p.membershipId ? await tx.membership.findUnique({ where: { id: p.membershipId }, select: { startDate: true } }) : null;
      return { kind: "paid" as const, planName: p.planName, startDay: formatStartDay(toDateString(m?.startDate ?? p.startDate)) };
    }
    // Money already received (being applied, or waiting for staff): never offer to pay again.
    if (p.applyError || p.paymentId) return { kind: "received" as const, planName: p.planName };
    const member = await tx.member.findFirst({ where: { id: p.memberId }, select: { firstName: true, lastName: true } });
    return {
      kind: "pay" as const,
      purchaseId: p.id,
      gymName: ctx.gym.name,
      brandColor: ctx.gym.brandColor,
      planName: p.planName,
      startDay: formatStartDay(toDateString(p.startDate)),
      amountMinor: p.totalMinor,
      currency: p.currency,
      keyId: p.keyId,
      orderId: p.orderId,
      memberName: member ? `${member.firstName} ${member.lastName}`.trim() : "",
      testMode: p.testMode,
    };
  });
}

const RECEIVED_MESSAGE = "Payment received. We'll let you know when your plan is active.";

export type CheckoutReply = { g?: string; m?: string; e?: string; s?: string; razorpay_order_id?: string; razorpay_payment_id?: string; razorpay_signature?: string };

/** The payment page's reply after Razorpay Checkout: verified with the purchase's own Key Secret. */
export async function confirmCheckout(purchaseId: string, reply: CheckoutReply): Promise<{ status: string; message: string }> {
  const link = verifyPayLink(purchaseId, new URLSearchParams({ g: reply.g ?? "", m: reply.m ?? "", e: reply.e ?? "", s: reply.s ?? "" }));
  if (!link) throw new ValidationError("This payment link has expired. Go back to the app and tap Pay again.");
  const ctx = await onlinePayContext(link.gymId);
  if (!ctx) throw new NotFoundError("Payment not found.");
  const { p, keys } = await inTenant(ctx, async (tx) => {
    const p = await tx.onlinePlanPurchase.findFirst({ where: { id: purchaseId, memberId: link.memberId } });
    const s = await tx.onlinePaymentSettings.findUnique({ where: { gymId: link.gymId } });
    return { p, keys: p ? keysFor(link.gymId, s, p.keyId) : null };
  });
  if (!p || !keys) throw new NotFoundError("Payment not found.");
  const paymentId = reply.razorpay_payment_id ?? "";
  if (reply.razorpay_order_id !== p.orderId || !checkoutSignatureOk(p.orderId, paymentId, reply.razorpay_signature, keys.keySecret)) {
    throw new ValidationError("We couldn't confirm this payment. If money was taken, it will be applied automatically.");
  }
  const api = razorpay(keys);
  let payment = (await api.orderPayments(p.orderId)).find((x) => x.id === paymentId);
  if (!payment) throw new ValidationError("We couldn't confirm this payment yet. We'll let you know when it's confirmed.");
  if (payment.status === "authorized") payment = await api.capture(payment.id, payment.amount, payment.currency);
  let done: Awaited<ReturnType<typeof completePurchase>>;
  try {
    done = await completePurchase(link.gymId, { orderId: p.orderId, payment, verifiedBy: "checkout" });
  } catch (error) {
    // The money is received; the detail stays with staff (Online purchases) and the logs.
    if (error instanceof NotAppliedError) return { status: "RECEIVED", message: RECEIVED_MESSAGE };
    throw error;
  }
  if (!done) throw new NotFoundError("Payment not found.");
  return { status: "PAID", message: paidMessage(p.planName, done.startDate) };
}
