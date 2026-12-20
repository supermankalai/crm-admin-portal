import "server-only";
import { localDate, localDateTime } from "@/domain/dates";
import { isAuthError, META_EVENT_MAX_AGE_DAYS } from "@/domain/meta";
import type { Tx } from "@/server/db/context";
import type { OwnerClient } from "@/server/db/owner";
import { getEnv } from "@/server/env";
import { logger } from "@/server/logger";
import { MetaApiError, type CapiEvent, type MetaGraph } from "@/server/meta/graph";
import { processMetaEvent, type MetaRunner } from "./process";
import { syncSpend } from "./spend";
import { metaTokens } from "./tokens";

/**
 * The jobs worker's Meta work (docs/MARKETING_META.md D4–D8), run every minute as the owner role:
 * free stuck events and retry failed ones, poll forms hourly (and import the last 30 days once after
 * connecting), send lead stages to Meta, and sync ad spend nightly. Each step for each gym has its
 * own try/catch, so one gym's trouble never stops the others.
 */

const HOUR = 3_600_000;
const DAY = 86_400_000;
const SEND_BATCH = 500;
const MAX_RETRIES_PER_RUN = 200;
const SPEND_SYNC_AT = "02:00";
/** A stored event the web process hasn't taken within this long is picked up by the worker. */
const PENDING_GRACE_MS = 2 * 60_000;
/** Meta's rate-limit codes: wait, don't split the batch. */
const THROTTLED = new Set([4, 17, 32, 613, 80004]);

export type MetaJobsResult = { retried: number; polled: number; imported: number; sent: number; expired: number; spendSynced: number; errors: number };

/** Owner-role transactions see every gym; functions need the app schema on the search path. */
function ownerRunner(db: OwnerClient): MetaRunner {
  const searchPath = `"${getEnv().DATABASE_SCHEMA}", public`;
  return (fn) =>
    db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('search_path', ${searchPath}, true)`;
      return fn(tx as Tx);
    });
}

export async function runMetaJobs(db: OwnerClient, graph: MetaGraph, now = new Date()): Promise<MetaJobsResult> {
  const r: MetaJobsResult = { retried: 0, polled: 0, imported: 0, sent: 0, expired: 0, spendSynced: 0, errors: 0 };
  const run = ownerRunner(db);
  const step = async (name: string, gymId: string | null, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (error) {
      r.errors++;
      logger.error("meta job step failed", { step: name, gymId, error: error instanceof Error ? error.message : "unknown" });
    }
  };

  // Stage events too old for Meta are never sent, whatever the gym's state.
  await step("expire", null, async () => {
    r.expired = (
      await db.metaConversionEvent.updateMany({
        where: { status: { in: ["PENDING", "FAILED"] }, eventTime: { lt: new Date(now.getTime() - META_EVENT_MAX_AGE_DAYS * DAY) } },
        data: { status: "EXPIRED", nextTryAt: null },
      })
    ).count;
  });
  // Abandoned connect windows hold a Meta token: drop them once expired.
  await step("pending", null, async () => {
    await db.metaConnectPending.deleteMany({ where: { expiresAt: { lt: now } } });
  });
  // A claim's 10-minute lease ran out (the process died mid-way): make the event due again.
  await step("free-stuck", null, async () => {
    await db.metaWebhookEvent.updateMany({ where: { status: "PROCESSING", nextTryAt: { lte: now } }, data: { status: "FAILED", nextTryAt: now, lastError: "Interrupted" } });
  });

  const connections = await db.metaConnection.findMany({
    where: { status: "CONNECTED", gym: { status: { in: ["ACTIVE", "TRIAL"] }, subscription: { plan: { featureMarketing: true } } } },
    include: { gym: { select: { timezone: true } }, forms: { select: { id: true, newestLeadAt: true } } },
  });

  for (const conn of connections) {
    await step("retry", conn.gymId, async () => {
      const due = await db.metaWebhookEvent.findMany({
        // PENDING too: events stored while the gym had to reconnect, or whose web process stopped
        // (a deploy) before taking them.
        where: {
          gymId: conn.gymId,
          OR: [{ status: "FAILED", nextTryAt: { lte: now } }, { status: "PENDING", receivedAt: { lte: new Date(now.getTime() - PENDING_GRACE_MS) } }],
        },
        select: { id: true },
        orderBy: { receivedAt: "asc" },
        take: MAX_RETRIES_PER_RUN,
      });
      for (const e of due) {
        const result = await processMetaEvent(run, graph, e.id, now);
        if (result !== "not_claimed") r.retried++;
      }
    });

    const pollDue = conn.importFrom !== null || !conn.lastPollAt || now.getTime() - conn.lastPollAt.getTime() >= HOUR;
    if (pollDue) await step("poll", conn.gymId, () => poll(db, run, graph, conn, now, r));

    if (conn.datasetId) await step("send", conn.gymId, () => sendStages(db, graph, conn, now, r));

    const tz = conn.gym.timezone;
    const today = localDate(now, tz);
    const syncFrom = localDateTime(today, SPEND_SYNC_AT, tz);
    const spendDue = conn.adAccountId && (!conn.lastSpendSyncAt || (now >= syncFrom && conn.lastSpendSyncAt < syncFrom));
    if (spendDue) {
      await step("spend", conn.gymId, async () => {
        try {
          r.spendSynced += await syncSpend(run, graph, conn, today, now);
        } catch (error) {
          // Try again after the next 02:00 (or with Refresh now), not every minute.
          await db.metaConnection.update({ where: { id: conn.id }, data: { lastSpendSyncAt: now }, select: { id: true } });
          if (error instanceof MetaApiError && isAuthError(error.code)) await needsReconnect(db, conn.id, `Meta error ${error.code}`);
          throw error;
        }
      });
    }
  }
  return r;
}

type Conn = Awaited<ReturnType<OwnerClient["metaConnection"]["findMany"]>>[number] & { forms: { id: string; newestLeadAt: Date | null }[] };

/** The hourly safety net (and, once after connecting, the 30-day import). */
async function poll(db: OwnerClient, run: MetaRunner, graph: MetaGraph, conn: Conn, now: Date, r: MetaJobsResult) {
  const pageToken = metaTokens(conn.gymId, conn.id).decPage(conn.pageTokenEnc);
  if (!pageToken) return;
  const importing = conn.importFrom !== null;
  const auth = async (error: unknown) => {
    if (error instanceof MetaApiError && isAuthError(error.code)) await needsReconnect(db, conn.id, `Meta error ${error.code}`);
  };
  let forms: { id: string; name: string; status: string }[];
  try {
    // Forms may have been added since connecting.
    forms = (await graph.listLeadForms(conn.pageId, pageToken)).slice(0, 200);
  } catch (error) {
    // Next try in an hour (an unfinished import tries again on the next run).
    await db.metaConnection.update({ where: { id: conn.id }, data: { lastPollAt: now }, select: { id: true } });
    await auth(error);
    throw error;
  }
  const known = new Map(conn.forms.map((f) => [f.id, f.newestLeadAt]));
  await run(async (tx) => {
    for (const f of forms) {
      await tx.metaLeadForm.upsert({
        where: { gymId_id: { gymId: conn.gymId, id: f.id } },
        create: { gymId: conn.gymId, id: f.id, connectionId: conn.id, name: f.name.slice(0, 200), status: f.status.slice(0, 20) },
        update: { name: f.name.slice(0, 200), status: f.status.slice(0, 20) },
        select: { id: true },
      });
    }
  });
  // Overlap the last poll by an hour: a lead submitted while Meta was slow is still picked up.
  const fallback = new Date((conn.lastPollAt ?? now).getTime() - HOUR);
  let firstError: unknown = null;
  for (const f of forms) {
    // One form failing doesn't stop the others.
    try {
      const since = conn.importFrom ?? known.get(f.id) ?? fallback;
      const leads = await graph.listFormLeads(f.id, pageToken, Math.floor(since.getTime() / 1000));
      let newest: Date | null = known.get(f.id) ?? null;
      for (const lead of leads) {
        const created = new Date(lead.created_time);
        const createdOk = Number.isFinite(created.getTime());
        if (createdOk && (!newest || created > newest)) newest = created;
        const [row] = await run((tx) =>
          tx.$queryRaw<{ id: string | null }[]>`SELECT app_meta_webhook_store(${conn.pageId}, ${lead.id}, ${lead.form_id ?? f.id}, ${lead.ad_id ?? null}, ${createdOk ? created : null}) AS id`
        );
        let eventId = row?.id ?? null;
        if (eventId) {
          if (importing) await db.metaWebhookEvent.update({ where: { id: eventId }, data: { viaImport: true }, select: { id: true } });
        } else {
          // Already stored: by the webhook (done), or stored but never processed — take that one.
          const stored = await db.metaWebhookEvent.findFirst({
            where: { gymId: conn.gymId, leadgenId: lead.id, OR: [{ status: "PENDING" }, { status: "FAILED", nextTryAt: { lte: now } }] },
            select: { id: true },
          });
          eventId = stored?.id ?? null;
        }
        if (!eventId) continue;
        const result = await processMetaEvent(run, graph, eventId, now);
        if (result === "created" || result === "repeat") {
          if (importing) r.imported++;
          else r.polled++;
        }
      }
      if (newest) await db.metaLeadForm.update({ where: { gymId_id: { gymId: conn.gymId, id: f.id } }, data: { newestLeadAt: newest }, select: { id: true } });
    } catch (error) {
      await auth(error);
      if (error instanceof MetaApiError && isAuthError(error.code)) throw error;
      firstError ??= error;
    }
  }
  // The import is done only when every form answered.
  await db.metaConnection.update({ where: { id: conn.id }, data: { lastPollAt: now, ...(firstError ? {} : { importFrom: null }) }, select: { id: true } });
  if (firstError) throw firstError;
}

async function needsReconnect(db: OwnerClient, connectionId: string, reason: string) {
  await db.metaConnection.updateMany({ where: { id: connectionId, status: "CONNECTED" }, data: { status: "NEEDS_RECONNECT", statusReason: reason, statusChangedAt: new Date() } });
}

type DueEvent = Awaited<ReturnType<OwnerClient["metaConversionEvent"]["findMany"]>>[number];

/** Backoff for a stage event Meta didn't take: 2, 4, 8 … minutes, at most 6 hours, until it's too old (then EXPIRED). */
function sendRetryAt(attempts: number, now: Date): Date {
  return new Date(now.getTime() + Math.min(2 ** Math.min(attempts + 1, 12), 360) * 60_000);
}

function toCapi(e: DueEvent): CapiEvent {
  return {
    event_name: e.eventName,
    event_time: Math.floor(e.eventTime.getTime() / 1000),
    action_source: "system_generated",
    user_data: { lead_id: e.metaLeadId },
    custom_data: {
      event_source: "crm",
      lead_event_source: "GymPilot",
      ...(e.valueMinor !== null && e.currency ? { value: e.valueMinor / 100, currency: e.currency } : {}),
    },
  };
}

/** Sends due lead stages to the gym's dataset, in batches Meta accepts. */
async function sendStages(db: OwnerClient, graph: MetaGraph, conn: Conn, now: Date, r: MetaJobsResult) {
  const token = metaTokens(conn.gymId, conn.id).decUser(conn.userTokenEnc);
  const datasetId = conn.datasetId;
  if (!token || !datasetId) return;

  const fail = async (batch: DueEvent[], lastError: string, next: (e: DueEvent) => Date) => {
    // One update per event: each has its own attempt count.
    for (const e of batch) {
      await db.metaConversionEvent.update({ where: { id: e.id }, data: { status: "FAILED", attempts: { increment: 1 }, lastError, nextTryAt: next(e) }, select: { id: true } });
    }
  };

  /** "stop" when nothing more should be sent this run (token refused, Meta throttling or down). */
  const send = async (batch: DueEvent[]): Promise<"ok" | "stop"> => {
    try {
      await graph.sendEvents(datasetId, token, batch.map(toCapi));
    } catch (error) {
      if (!(error instanceof MetaApiError)) {
        await fail(batch, "Send failed", (e) => sendRetryAt(e.attempts, now));
        throw error;
      }
      const lastError = `Meta error ${error.code}`;
      if (isAuthError(error.code)) {
        await fail(batch, lastError, () => now);
        await needsReconnect(db, conn.id, lastError);
        return "stop";
      }
      const rejected = error.status >= 400 && error.status < 500 && !THROTTLED.has(error.code);
      if (rejected && batch.length > 1) {
        // Meta refuses the whole batch for one bad event: halve until it's found.
        const mid = Math.ceil(batch.length / 2);
        if ((await send(batch.slice(0, mid))) === "stop") return "stop";
        return send(batch.slice(mid));
      }
      await fail(batch, lastError, (e) => sendRetryAt(e.attempts, now));
      return rejected ? "ok" : "stop";
    }
    await db.metaConversionEvent.updateMany({
      where: { id: { in: batch.map((e) => e.id) } },
      data: { status: "SENT", sentAt: now, nextTryAt: null, lastError: null, attempts: { increment: 1 } },
    });
    r.sent += batch.length;
    return "ok";
  };

  for (;;) {
    const due = await db.metaConversionEvent.findMany({
      where: { gymId: conn.gymId, OR: [{ status: "PENDING" }, { status: "FAILED", nextTryAt: { lte: now } }] },
      orderBy: { eventTime: "asc" },
      take: SEND_BATCH,
    });
    if (!due.length || (await send(due)) === "stop" || due.length < SEND_BATCH) return;
  }
}
