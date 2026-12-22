import "server-only";
import { isTestKey, ONLINE_PAY_LIMITS, sellOnlineProblem, SWITCH_PROBLEM_TEXT, switchProblem } from "@/domain/online-pay";
import type { RazorpayKeysInput } from "@/lib/validation/online-pay";
import { recordAudit } from "@/server/audit/tenant-audit";
import { decryptField, encryptField } from "@/server/crypto";
import type { Tx } from "@/server/db/context";
import { getEnv } from "@/server/env";
import { FeatureNotInPlanError, ValidationError } from "@/server/errors";
import { razorpay, RazorpayError } from "@/server/razorpay/client";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";

/**
 * The owner's Razorpay connection and the "Members can pay online" switch
 * (docs/superpowers/specs/2026-12-23-online-plan-payments-design.md). Secrets are encrypted and bound
 * to the gym; replaced keys are kept while orders made with them may still be paid.
 */

const HOUR = 3_600_000;

export function onlinePayAvailable(ctx: { plan: TenantContext["plan"] }): boolean {
  return !!ctx.plan?.features.onlinePayments;
}

function assertFeature(ctx: TenantContext) {
  if (!onlinePayAvailable(ctx)) throw new FeatureNotInPlanError("Online payments aren't included in your GymPilot plan.");
}

export function secretCrypto(gymId: string) {
  const c = (field: string) => ({ gymId, model: "OnlinePaymentSettings", field, recordId: gymId });
  return {
    encKey: (v: string) => encryptField(v, c("keySecret")),
    encHook: (v: string) => encryptField(v, c("webhookSecret")),
    decKey: (v: string) => decryptField(v, c("keySecret")),
    decHook: (v: string) => decryptField(v, c("webhookSecret")),
  };
}

export function webhookUrl(gymId: string): string {
  return `${getEnv().APP_URL.replace(/\/$/, "")}/api/razorpay/webhook/${gymId}`;
}

/** Plans members could buy right now: ticked, active, not a trial, a total of at least ₹1. */
export async function sellablePlanCount(tx: Tx, ctx: TenantContext): Promise<number> {
  const plans = await tx.membershipPlan.findMany({ where: { sellOnline: true, isActive: true, deletedAt: null }, select: { type: true, isActive: true, priceMinor: true } });
  return plans.filter((p) => !sellOnlineProblem(p, ctx.gym.taxRateBps, ctx.gym.currency)).length;
}

/** The newest unpaid purchase made with these keys that may still be paid, if any. */
/**
 * One previous key set is kept. Replacing or disconnecting again while both the current and the
 * previous keys have orders that may still be paid would drop keys those payments need, so it's
 * refused until the previous keys are retired.
 */
async function assertPrevNotNeeded(tx: Tx, s: { prevKeyId: string | null; prevRetireAt: Date | null }, now: Date, timeZone: string) {
  if (!s.prevKeyId || !(await newestOpenOrder(tx, s.prevKeyId, now))) return;
  const when = s.prevRetireAt ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone }).format(s.prevRetireAt) : "tomorrow";
  throw new ValidationError(`Payments started with your previous keys may still arrive. Try again after ${when}, once they've been checked.`);
}

async function newestOpenOrder(tx: Tx, keyId: string, now: Date): Promise<Date | null> {
  if (!keyId) return null;
  const p = await tx.onlinePlanPurchase.findFirst({
    where: { keyId, status: "CREATED", createdAt: { gt: new Date(now.getTime() - ONLINE_PAY_LIMITS.expireHours * HOUR) } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return p?.createdAt ?? null;
}

const retireAt = (newest: Date, now: Date) => new Date(Math.max(now.getTime(), newest.getTime()) + ONLINE_PAY_LIMITS.keyRetireHours * HOUR);

export async function getOnlinePaySettings(ctx: TenantContext) {
  assertCan(ctx, "payments.online.manage");
  const featureOn = onlinePayAvailable(ctx);
  return inTenant(ctx, async (tx) => {
    const s = await tx.onlinePaymentSettings.findUnique({ where: { gymId: ctx.gym.id } });
    const connected = !!s?.keyId;
    const sellablePlans = await sellablePlanCount(tx, ctx);
    let secretLast4: string | null = null;
    if (s && connected) {
      try {
        secretLast4 = secretCrypto(ctx.gym.id).decKey(s.keySecretEnc).slice(-4);
      } catch {
        secretLast4 = null;
      }
    }
    return {
      featureOn,
      currencyOk: ctx.gym.currency === "INR",
      connected,
      keyId: connected ? s!.keyId : null,
      secretLast4,
      testMode: connected ? s!.testMode : false,
      enabled: !!s?.enabled && connected,
      lastWebhookAt: s?.lastWebhookAt ?? null,
      webhookUrl: webhookUrl(ctx.gym.id),
      sellablePlans,
      problem: switchProblem({ connected, currency: ctx.gym.currency, sellablePlans }),
    };
  });
}

export async function saveRazorpayKeys(ctx: TenantContext, input: RazorpayKeysInput, meta: RequestMeta) {
  assertCan(ctx, "payments.online.manage");
  assertWritable(ctx);
  assertFeature(ctx);
  try {
    await razorpay({ keyId: input.keyId, keySecret: input.keySecret }).verifyKeys();
  } catch (error) {
    if (error instanceof RazorpayError) throw new ValidationError(error.message, { keySecret: [error.message] });
    throw error;
  }
  const c = secretCrypto(ctx.gym.id);
  const now = new Date();
  const testMode = isTestKey(input.keyId);
  await inTenant(ctx, async (tx) => {
    const s = await tx.onlinePaymentSettings.findUnique({ where: { gymId: ctx.gym.id } });
    const fresh = { keyId: input.keyId, keySecretEnc: c.encKey(input.keySecret), webhookSecretEnc: c.encHook(input.webhookSecret), testMode, updatedById: ctx.staffId };
    if (!s) {
      await tx.onlinePaymentSettings.create({ data: { gymId: ctx.gym.id, ...fresh }, select: { id: true } });
    } else {
      // Keys with orders that may still be paid are kept aside, so those payments still verify.
      const open = s.keyId && s.keyId !== input.keyId ? await newestOpenOrder(tx, s.keyId, now) : null;
      if (open && s.prevKeyId !== s.keyId) await assertPrevNotNeeded(tx, s, now, ctx.gym.timezone);
      const aside = open ? { prevKeyId: s.keyId, prevKeySecretEnc: s.keySecretEnc, prevWebhookSecretEnc: s.webhookSecretEnc, prevRetireAt: retireAt(open, now) } : {};
      await tx.onlinePaymentSettings.update({ where: { gymId: ctx.gym.id }, data: { ...fresh, ...aside }, select: { id: true } });
    }
    await recordAudit(tx, ctx, { action: "online_pay.keys_saved", entityType: "OnlinePaymentSettings", entityId: ctx.gym.id, changes: { keyId: input.keyId, testMode } }, meta);
  });
}

export async function disconnectRazorpay(ctx: TenantContext, meta: RequestMeta) {
  assertCan(ctx, "payments.online.manage");
  assertWritable(ctx);
  const now = new Date();
  await inTenant(ctx, async (tx) => {
    const s = await tx.onlinePaymentSettings.findUnique({ where: { gymId: ctx.gym.id } });
    if (!s) return;
    const openCurrent = await newestOpenOrder(tx, s.keyId, now);
    const openPrev = s.prevKeyId && (!s.prevRetireAt || s.prevRetireAt > now) ? await newestOpenOrder(tx, s.prevKeyId, now) : null;
    if (openCurrent && s.prevKeyId && s.prevKeyId !== s.keyId) await assertPrevNotNeeded(tx, s, now, ctx.gym.timezone);
    if (!openCurrent && !openPrev) {
      await tx.onlinePaymentSettings.delete({ where: { gymId: ctx.gym.id } });
    } else {
      // New payments stop at once; keys of orders that may still be paid stay aside until the jobs worker clears them.
      const aside = openCurrent ? { prevKeyId: s.keyId, prevKeySecretEnc: s.keySecretEnc, prevWebhookSecretEnc: s.webhookSecretEnc, prevRetireAt: retireAt(openCurrent, now) } : {};
      await tx.onlinePaymentSettings.update({ where: { gymId: ctx.gym.id }, data: { enabled: false, keyId: "", keySecretEnc: "", webhookSecretEnc: "", testMode: false, updatedById: ctx.staffId, ...aside }, select: { id: true } });
    }
    await recordAudit(tx, ctx, { action: "online_pay.disconnected", entityType: "OnlinePaymentSettings", entityId: ctx.gym.id, changes: { keyId: s.keyId } }, meta);
  });
}

export async function setOnlinePayEnabled(ctx: TenantContext, enabled: boolean, meta: RequestMeta) {
  assertCan(ctx, "payments.online.manage");
  assertWritable(ctx);
  assertFeature(ctx);
  await inTenant(ctx, async (tx) => {
    const s = await tx.onlinePaymentSettings.findUnique({ where: { gymId: ctx.gym.id } });
    if (enabled) {
      const problem = switchProblem({ connected: !!s?.keyId, currency: ctx.gym.currency, sellablePlans: await sellablePlanCount(tx, ctx) });
      if (problem) throw new ValidationError(SWITCH_PROBLEM_TEXT[problem]);
    }
    if (!s) return;
    await tx.onlinePaymentSettings.update({ where: { gymId: ctx.gym.id }, data: { enabled, updatedById: ctx.staffId }, select: { id: true } });
    await recordAudit(tx, ctx, { action: enabled ? "online_pay.enabled" : "online_pay.disabled", entityType: "OnlinePaymentSettings", entityId: ctx.gym.id, changes: { enabled } }, meta);
  });
}
