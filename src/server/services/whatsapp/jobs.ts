import "server-only";
import { localDate, localTime } from "@/domain/dates";
import { isAuthError } from "@/domain/meta";
import { WA_KINDS } from "@/domain/whatsapp";
import type { OwnerClient } from "@/server/db/owner";
import { logger } from "@/server/logger";
import { WhatsAppApiError, type WhatsAppGraph } from "@/server/whatsapp/graph";
import { runLeadAutomation, type LeadAutoRun } from "./lead-automation";
import { queueDailyReminders } from "./queue";
import { sendDue } from "./send";
import { waAlert, whatsappCrypto } from "./shared";
import { pollPendingTemplates, submitMissingKinds } from "./templates";
import { syncUsage } from "./usage";
import { processWebhookEvents } from "./webhook";

/**
 * WhatsApp's part of the jobs worker (scripts/jobs-run.ts, every minute). Each step is isolated:
 * one gym's failure never stops another's messages.
 */

const HEALTH_EVERY_MS = 60 * 60_000;

/** Meta's updates are kept this long after they're handled, for troubleshooting. */
const EVENT_KEEP_MS = 30 * 86_400_000;

export type WhatsAppJobsResult = { queued: number; sent: number; failed: number; expired: number; events: number; templates: number; usage: number; errors: number; leads: LeadAutoRun };

const ACTIVE_GYM = { status: { in: ["ACTIVE", "TRIAL"] as ("ACTIVE" | "TRIAL")[] }, subscription: { plan: { featureMarketing: true } } };

/** Hourly: the number's quality rating, display-name review and messaging limit. */
export async function pollHealth(db: OwnerClient, graph: WhatsAppGraph, now = new Date()): Promise<number> {
  const conns = await db.whatsAppConnection.findMany({
    where: {
      status: { in: ["CONNECTED", "PAYMENT_NEEDED"] },
      tokenEnc: { not: null },
      gym: ACTIVE_GYM,
      OR: [{ lastHealthAt: null }, { lastHealthAt: { lt: new Date(now.getTime() - HEALTH_EVERY_MS) } }],
    },
    select: { id: true, gymId: true, phoneNumberId: true, tokenEnc: true },
  });
  let checked = 0;
  for (const c of conns) {
    const token = whatsappCrypto(c.gymId, c.id).decToken(c.tokenEnc);
    if (!token) continue;
    try {
      const p = await graph.phoneNumber(c.phoneNumberId, token);
      await db.whatsAppConnection.update({ where: { id: c.id }, data: { quality: p.quality, nameStatus: p.nameStatus, limitTier: p.limitTier, verifiedName: p.verifiedName.slice(0, 200) || undefined, lastHealthAt: now } });
      checked++;
    } catch (error) {
      await db.whatsAppConnection.update({ where: { id: c.id }, data: { lastHealthAt: now } });
      if (error instanceof WhatsAppApiError && error.code !== null && isAuthError(error.code)) {
        const changed = await db.whatsAppConnection.updateMany({ where: { id: c.id, status: { not: "NEEDS_RECONNECT" } }, data: { status: "NEEDS_RECONNECT", statusReason: `Meta error ${error.code}`, statusChangedAt: now } });
        if (changed.count) await waAlert(db, c.gymId, "reconnect", `${c.id}:${now.getTime()}`, c.id);
      } else logger.warn("whatsapp health check failed", { gymId: c.gymId });
    }
  }
  return checked;
}

export async function runWhatsAppJobs(db: OwnerClient, graph: WhatsAppGraph, now = new Date()): Promise<WhatsAppJobsResult> {
  const r: WhatsAppJobsResult = { queued: 0, sent: 0, failed: 0, expired: 0, events: 0, templates: 0, usage: 0, errors: 0, leads: { started: 0, queued: 0, finished: 0, stopped: 0 } };
  const step = async (name: string, gymId: string | null, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (error) {
      r.errors++;
      logger.error("whatsapp job step failed", { step: name, gymId, error: error instanceof Error ? error.message : "unknown" });
    }
  };

  await step("events", null, async () => {
    r.events = await processWebhookEvents(db, graph, now);
  });
  await step("cleanup", null, async () => {
    await db.whatsAppWebhookEvent.deleteMany({ where: { status: { in: ["DONE", "FAILED"] }, receivedAt: { lt: new Date(now.getTime() - EVENT_KEEP_MS) } } });
  });

  const conns = await db.whatsAppConnection.findMany({
    where: { status: { not: "DISCONNECTED" }, gym: ACTIVE_GYM },
    select: { id: true, gymId: true, status: true, wabaId: true, tokenEnc: true, currency: true, lastUsageSyncAt: true, gym: { select: { timezone: true } } },
  });
  for (const c of conns) {
    await step("reminders", c.gymId, async () => {
      const q = await queueDailyReminders(db, c.gymId, now);
      r.queued += q.expiring + q.expired;
    });
    // Automatic lead messages (lead follow-ups part 2), queued before the send step below.
    await step("leads", c.gymId, async () => {
      const l = await runLeadAutomation(db, c.gymId, now);
      r.leads.started += l.started;
      r.leads.queued += l.queued;
      r.leads.finished += l.finished;
      r.leads.stopped += l.stopped;
    });
  }

  await step("send", null, async () => {
    const s = await sendDue(db, graph, now);
    r.sent += s.sent;
    r.failed += s.failed;
    r.expired += s.expired;
  });
  await step("templates", null, async () => {
    r.templates = await pollPendingTemplates(db, graph, now);
  });

  // Messages added after a gym connected (the lead messages) go to Meta once, switched off.
  const rowCounts = await db.whatsAppTemplate.groupBy({ by: ["gymId"], where: { gymId: { in: conns.map((c) => c.gymId) } }, _count: { _all: true } });
  const haveRows = new Map(rowCounts.map((x) => [x.gymId, x._count._all]));
  for (const c of conns) {
    if (c.status !== "CONNECTED" || (haveRows.get(c.gymId) ?? 0) >= WA_KINDS.length) continue;
    const token = whatsappCrypto(c.gymId, c.id).decToken(c.tokenEnc);
    if (!token) continue;
    await step("new templates", c.gymId, async () => {
      await submitMissingKinds((fn) => fn(db), graph, { gymId: c.gymId, wabaId: c.wabaId, token });
    });
  }
  await step("health", null, async () => {
    await pollHealth(db, graph, now);
  });

  // Cost from Meta: once a night after 02:00 gym time.
  for (const c of conns) {
    const tz = c.gym.timezone;
    const today = localDate(now, tz);
    if (localTime(now, tz) < "02:00" || (c.lastUsageSyncAt && localDate(c.lastUsageSyncAt, tz) === today)) continue;
    const token = whatsappCrypto(c.gymId, c.id).decToken(c.tokenEnc);
    if (!token) continue;
    await step("usage", c.gymId, async () => {
      r.usage += await syncUsage((fn) => fn(db), graph, { id: c.id, gymId: c.gymId, wabaId: c.wabaId, token, currency: c.currency }, now);
    });
  }
  return r;
}
