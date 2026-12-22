import "server-only";
import { createId } from "@paralleldrive/cuid2";
import { fromDateString, toDateString, type DateString } from "@/domain/dates";
import { priceMembershipSale, renewalStartDate } from "@/domain/billing";
import { ONLINE_PAY_LIMITS, paidMessage, SELL_ONLINE_PROBLEM_TEXT, sellOnlineProblem, type PurchaseStatus } from "@/domain/online-pay";
import type { StartPurchaseInput } from "@/lib/validation/online-pay";
import { recordAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { getEnv } from "@/server/env";
import { AppError, FeatureNotInPlanError, NotFoundError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { assertWithinLimit } from "@/server/plan/limits";
import { razorpay, RazorpayError } from "@/server/razorpay/client";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { MemberContext } from "@/server/tenant/member";
import type { TenantContext } from "@/server/tenant/types";
import { todayFor } from "../members/shared";
import { keysFor, reconcilePurchase } from "./complete";
import { onlinePayContext } from "./context";
import { payLinkPath } from "./link";
import { onlinePayAvailable } from "./settings";

/**
 * A member buying a plan in the app (docs/superpowers/specs/2026-12-23-online-plan-payments-design.md).
 * The member is verified by their app token; the work runs in the gym's owner context, always
 * filtered to that member.
 */

const MINUTE = 60_000;

export type OnlinePlan = { id: string; name: string; durationDays: number; totalMinor: number; currency: string; startDate: DateString; current: boolean };

type Offer = { ctx: TenantContext; available: boolean; testMode: boolean; plans: OnlinePlan[]; keyId: string | null };

async function offerFor(member: MemberContext): Promise<Offer | null> {
  const ctx = await onlinePayContext(member.gym.id);
  if (!ctx) return null;
  return inTenant(ctx, async (tx) => {
    const s = await tx.onlinePaymentSettings.findUnique({ where: { gymId: ctx.gym.id } });
    const today = todayFor(ctx);
    const latest = await tx.membership.findFirst({
      where: { memberId: member.memberId, status: { in: ["ACTIVE", "FROZEN"] }, endDate: { gte: fromDateString(today) } },
      orderBy: { endDate: "desc" },
      select: { endDate: true, planId: true },
    });
    const startDate = renewalStartDate(today, latest ? toDateString(latest.endDate) : null);
    const rows = await tx.membershipPlan.findMany({ where: { sellOnline: true, isActive: true, deletedAt: null }, orderBy: [{ durationDays: "asc" }, { priceMinor: "asc" }] });
    const plans = rows
      .filter((p) => !sellOnlineProblem(p, ctx.gym.taxRateBps, ctx.gym.currency))
      .map((p) => ({ id: p.id, name: p.name, durationDays: p.durationDays, totalMinor: priceMembershipSale(p, ctx.gym.taxRateBps, startDate, today).totalMinor, currency: ctx.gym.currency, startDate, current: p.id === latest?.planId }))
      .sort((a, b) => Number(b.current) - Number(a.current));
    const connected = !!s?.keyId;
    const available = onlinePayAvailable(member) && !!s?.enabled && connected && ctx.gym.currency === "INR" && member.access.writable && plans.length > 0;
    return { ctx, available, testMode: connected && !!s?.testMode, plans, keyId: connected ? s!.keyId : null };
  });
}

export async function listOnlinePlans(member: MemberContext): Promise<{ available: boolean; testMode: boolean; plans: OnlinePlan[] }> {
  const offer = await offerFor(member);
  if (!offer || !offer.available) return { available: false, testMode: false, plans: [] };
  return { available: true, testMode: offer.testMode, plans: offer.plans };
}

export function payUrl(purchaseId: string, gymId: string, memberId: string) {
  return `${getEnv().APP_URL.replace(/\/$/, "")}${payLinkPath(purchaseId, gymId, memberId)}`;
}

export async function startPurchase(member: MemberContext, input: StartPurchaseInput, meta: RequestMeta): Promise<{ purchaseId: string; payUrl: string; status: PurchaseStatus }> {
  if (!onlinePayAvailable(member)) throw new FeatureNotInPlanError("Online payments aren't included in your gym's plan.");
  const offer = await offerFor(member);
  if (!offer || !offer.available || !offer.keyId) throw new ValidationError("Online payment isn't available right now. Renew at the front desk.");
  const { ctx } = offer;
  const plan = offer.plans.find((p) => p.id === input.planId);
  if (!plan) {
    const row = await inTenant(ctx, (tx) => tx.membershipPlan.findFirst({ where: { id: input.planId, deletedAt: null } }));
    const problem = row && (sellOnlineProblem(row, ctx.gym.taxRateBps, ctx.gym.currency) ?? (row.sellOnline ? null : "inactive"));
    throw new ValidationError(problem && row?.sellOnline ? SELL_ONLINE_PROBLEM_TEXT[problem] : "This plan can't be bought in the app.", { planId: ["Choose another plan"] });
  }

  // Reuse an open purchase for the same plan and price (a double tap, or coming back to pay).
  const reused = await inTenant(ctx, async (tx) => {
    const m = await tx.member.findFirst({ where: { id: member.memberId, deletedAt: null }, select: { prospect: true } });
    if (!m) throw new NotFoundError("Member not found.");
    // A trial visitor becomes a member with this purchase: check the gym's member limit before any money is taken.
    if (m.prospect) await assertWithinLimit(ctx, tx, "members");
    return tx.onlinePlanPurchase.findFirst({
      where: { memberId: member.memberId, planId: plan.id, totalMinor: plan.totalMinor, status: "CREATED", applyError: null, createdAt: { gt: new Date(Date.now() - ONLINE_PAY_LIMITS.reuseMinutes * MINUTE) } },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
  });
  if (reused) return { purchaseId: reused.id, payUrl: payUrl(reused.id, ctx.gym.id, member.memberId), status: "CREATED" };

  const keys = await inTenant(ctx, async (tx) => keysFor(ctx.gym.id, await tx.onlinePaymentSettings.findUnique({ where: { gymId: ctx.gym.id } }), offer.keyId!));
  if (!keys) throw new ValidationError("Online payment isn't available right now. Renew at the front desk.");
  const today = todayFor(ctx);
  const planNow = await planPrice(ctx, plan.id);
  const priced = priceMembershipSale(planNow, ctx.gym.taxRateBps, plan.startDate, today);
  const purchaseId = createId();
  let order: { id: string };
  try {
    order = await razorpay(keys).createOrder({ amount: priced.totalMinor, currency: "INR", receipt: purchaseId, notes: { gymId: ctx.gym.id, memberId: member.memberId, planId: plan.id } });
  } catch (error) {
    logger.error("razorpay order failed", { gymId: ctx.gym.id, error: error instanceof Error ? error.message : "unknown" });
    throw new AppError(error instanceof RazorpayError && error.status === 401 ? "Online payment isn't working right now. Renew at the front desk." : "Couldn't start the payment. Try again.", "online_pay_order_failed", 502);
  }
  await inTenant(ctx, async (tx) => {
    await tx.onlinePlanPurchase.create({
      data: {
        id: purchaseId, gymId: ctx.gym.id, memberId: member.memberId, planId: plan.id, planName: plan.name, durationDays: planNow.durationDays, classCredits: planNow.classCredits,
        subtotalMinor: priced.subtotalMinor, taxMinor: priced.taxMinor, totalMinor: priced.totalMinor, currency: ctx.gym.currency,
        startDate: fromDateString(plan.startDate), keyId: keys.keyId, orderId: order.id, testMode: offer.testMode,
      },
      select: { id: true },
    });
    await recordAudit(tx, ctx, { action: "online_pay.purchase_started", entityType: "OnlinePlanPurchase", entityId: purchaseId, changes: { plan: plan.name, totalMinor: priced.totalMinor, memberId: member.memberId } }, meta);
  });
  return { purchaseId, payUrl: payUrl(purchaseId, ctx.gym.id, member.memberId), status: "CREATED" };
}

async function planPrice(ctx: TenantContext, planId: string) {
  return inTenant(ctx, (tx) => tx.membershipPlan.findUniqueOrThrow({ where: { id: planId }, select: { priceMinor: true, durationDays: true, classCredits: true } }));
}

export type PurchaseView = { status: PurchaseStatus; planName: string; startDate: DateString; totalMinor: number; message: string | null; testMode: boolean };

async function view(tx: Tx, p: { status: PurchaseStatus; planName: string; startDate: Date; totalMinor: number; membershipId: string | null; testMode: boolean }): Promise<PurchaseView> {
  let startDate = toDateString(p.startDate);
  if (p.status === "PAID" && p.membershipId) {
    const m = await tx.membership.findUnique({ where: { id: p.membershipId }, select: { startDate: true } });
    if (m) startDate = toDateString(m.startDate);
  }
  const message = p.status === "PAID" ? paidMessage(p.planName, startDate) : p.status === "FAILED" || p.status === "EXPIRED" ? "Payment not finished" : null;
  return { status: p.status, planName: p.planName, startDate, totalMinor: p.totalMinor, message, testMode: p.testMode };
}

/** A member's own purchase. While it's open, Razorpay is asked first (the member may have just paid). */
export async function purchaseStatus(member: MemberContext, purchaseId: string): Promise<PurchaseView> {
  const ctx = await onlinePayContext(member.gym.id);
  if (!ctx) throw new NotFoundError("Payment not found.");
  const find = () => inTenant(ctx, (tx) => tx.onlinePlanPurchase.findFirst({ where: { id: purchaseId, memberId: member.memberId } }));
  const p = await find();
  if (!p) throw new NotFoundError("Payment not found.");
  if (p.status === "CREATED" || p.status === "FAILED") {
    await reconcilePurchase(ctx.gym.id, p.id).catch((error: unknown) => logger.warn("online payment check failed", { error: error instanceof Error ? error.message : "unknown" }));
  }
  return inTenant(ctx, async (tx) => view(tx, (await tx.onlinePlanPurchase.findFirstOrThrow({ where: { id: purchaseId, memberId: member.memberId } }))));
}

/** Staff (Payments → Online purchases): ask Razorpay again and apply a received payment. */
export async function checkPurchase(ctx: TenantContext, purchaseId: string) {
  assertCan(ctx, "payments.record");
  const p = await inTenant(ctx, (tx) => tx.onlinePlanPurchase.findFirst({ where: { id: purchaseId }, select: { id: true } }));
  if (!p) throw new NotFoundError("Payment not found.");
  return reconcilePurchase(ctx.gym.id, p.id);
}

export { checkPurchase as applyNow, checkPurchase as checkNow };
