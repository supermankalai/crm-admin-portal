import "server-only";
import { ONLINE_PAY_LIMITS } from "@/domain/online-pay";
import { inTenant } from "@/server/tenant/guards";
import type { OwnerClient } from "@/server/db/owner";
import { logger } from "@/server/logger";
import { reconcilePurchase } from "./complete";
import { onlinePayContext } from "./context";

/**
 * Online payments' part of the jobs worker (scripts/jobs-run.ts). Per gym with settings:
 * - asks Razorpay about purchases left open 10 minutes to a day (the member closed the app, the
 *   webhook didn't arrive) and applies money received;
 * - re-checks purchases marked failed in the last two days (the member may have retried and paid);
 * - expires purchases open longer than a day, after one last check. A purchase whose money was
 *   received but couldn't be applied (applyError) is never expired: staff apply it;
 * - drops a previous key set after its retire time once no open purchase uses it;
 * - removes a disconnected gym's settings once nothing needs its old keys.
 * One purchase's or gym's failure never stops the others. Logs counts only.
 */

const RECONCILE_AFTER_MS = 10 * 60_000;
const EXPIRE_AFTER_MS = ONLINE_PAY_LIMITS.expireHours * 3_600_000;
/** A failed attempt can be followed by a successful retry on the same order: keep checking this long. */
const RECHECK_FAILED_MS = 2 * EXPIRE_AFTER_MS;

export type OnlinePayJobsResult = { checked: number; paid: number; expired: number; keysCleared: number; removed: number; errors: number };

export async function runOnlinePayJobs(db: OwnerClient, now = new Date()): Promise<OnlinePayJobsResult> {
  const result: OnlinePayJobsResult = { checked: 0, paid: 0, expired: 0, keysCleared: 0, removed: 0, errors: 0 };
  const rows = await db.onlinePaymentSettings.findMany({ select: { gymId: true } });
  for (const { gymId } of rows) {
    try {
      await runForGym(gymId, now, result);
    } catch (error) {
      result.errors++;
      logger.error("online payment job failed", { gymId, error: error instanceof Error ? error.message : "unknown" });
    }
  }
  return result;
}

async function runForGym(gymId: string, now: Date, result: OnlinePayJobsResult) {
  const ctx = await onlinePayContext(gymId);
  if (!ctx) return;
  const open = await inTenant(ctx, (tx) =>
    tx.onlinePlanPurchase.findMany({
      where: {
        createdAt: { lt: new Date(now.getTime() - RECONCILE_AFTER_MS) },
        OR: [{ status: "CREATED" }, { status: "FAILED", createdAt: { gt: new Date(now.getTime() - RECHECK_FAILED_MS) } }],
      },
      select: { id: true, status: true, createdAt: true, applyError: true },
      orderBy: { createdAt: "asc" },
    })
  );
  for (const p of open) {
    result.checked++;
    let status: string | null = null;
    try {
      status = await reconcilePurchase(gymId, p.id);
    } catch (error) {
      result.errors++;
      logger.warn("online payment check failed", { gymId, purchaseId: p.id, error: error instanceof Error ? error.message : "unknown" });
      // Razorpay unreachable: don't expire on a failed check, try again next run.
      continue;
    }
    if (status === "PAID") result.paid++;
    else if (p.status === "CREATED" && status === "CREATED" && !p.applyError && p.createdAt.getTime() < now.getTime() - EXPIRE_AFTER_MS) {
      const done = await inTenant(ctx, (tx) => tx.onlinePlanPurchase.updateMany({ where: { id: p.id, status: "CREATED", applyError: null }, data: { status: "EXPIRED" } }));
      result.expired += done.count;
    }
  }

  await inTenant(ctx, async (tx) => {
    const s = await tx.onlinePaymentSettings.findUnique({ where: { gymId } });
    if (!s) return;
    let prevKeyId = s.prevKeyId;
    if (prevKeyId && (!s.prevRetireAt || s.prevRetireAt <= now)) {
      const inUse = await tx.onlinePlanPurchase.count({ where: { keyId: prevKeyId, status: "CREATED" } });
      if (!inUse) {
        await tx.onlinePaymentSettings.update({ where: { gymId }, data: { prevKeyId: null, prevKeySecretEnc: null, prevWebhookSecretEnc: null, prevRetireAt: null }, select: { id: true } });
        result.keysCleared++;
        prevKeyId = null;
      }
    }
    if (s.keyId === "" && !prevKeyId) {
      await tx.onlinePaymentSettings.delete({ where: { gymId } });
      result.removed++;
    }
  });
}
