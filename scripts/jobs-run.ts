/**
 * Scheduled maintenance jobs. Run every few minutes from cron / Windows Task Scheduler:
 *   npm run jobs:run
 *
 * - Marks trials and subscriptions whose period ended as EXPIRED (with history).
 *   (Read-only mode does not depend on this — it is computed from dates per request —
 *   but the job keeps statuses and the platform dashboard accurate.)
 * - Removes stale rate-limit buckets.
 * - Generates in-app alerts (expiring memberships, overdue payments, plan limits, renewals, full
 *   classes) and member reminders (class reminders, membership ending, payment due) for every
 *   active gym. Idempotent: each alert has a dedupe key, so re-runs never repeat one.
 * - Sends push alerts for new notifications and checks Expo's delivery receipts (invalid device
 *   tokens are dropped). PUSH_PROVIDER=dev-outbox writes them to .dev-outbox/*.push.json.
 * - Closes LiveKit rooms of live sessions that have ended or were cancelled (when LIVEKIT_* is set).
 * - Expenses: puts repeating bills' next dues on the list and records bills set to record themselves.
 *
 *   npm run jobs:watch   runs it every minute (handy while testing reminders and push locally).
 *
 * - Reminds people whose free trial request was approved 3+ days ago but who haven't set up their
 *   gym yet (once, with a fresh link).
 *
 * - Meta lead ads (when META_* is set): retries, the hourly safety-net poll and connect-time import,
 *   sending lead stages to Meta, and the nightly ad-spend sync.
 *
 * - Online plan payments: applies late payments, expires purchases left open a day, drops retired
 *   Razorpay keys (docs/ONLINE_PAYMENTS.md).
 *
 * Runs as the OWNER role, like other operational scripts. Logs counts only.
 */
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

async function runOnce() {
  const { getEnv } = await import("@/server/env");
  const { createPrismaClient } = await import("@/server/db/create-client");
  const { generateGymNotifications } = await import("@/server/notifications");
  const { getPushProvider } = await import("@/server/push/provider");
  const { checkPushReceipts, deliverPendingPushes } = await import("@/server/push/deliver");
  const { closeEndedLiveRooms } = await import("@/server/services/live/close-ended");
  const { sendSetupReminders } = await import("@/server/services/signup");
  const { metaGraph } = await import("@/server/meta/graph");
  const { runMetaJobs } = await import("@/server/services/marketing/meta/jobs");
  const { whatsappGraph } = await import("@/server/whatsapp/graph");
  const { runWhatsAppJobs } = await import("@/server/services/whatsapp/jobs");
  const { runOnlinePayJobs } = await import("@/server/services/online-pay/jobs");
  const { runExpenseJobs } = await import("@/server/services/expenses/bills");
  const { localDate } = await import("@/domain/dates");
  const env = getEnv();
  if (!env.MIGRATION_DATABASE_URL) throw new Error("MIGRATION_DATABASE_URL is required");
  const db = createPrismaClient(env.MIGRATION_DATABASE_URL, env.DATABASE_SCHEMA, 1);
  try {
    // The owner role has no search_path for the app schema, so qualify the function.
    const [expired] = await db.$queryRawUnsafe<{ n: number }[]>(`SELECT "${env.DATABASE_SCHEMA}".expire_due_subscriptions() AS n`);
    const buckets = await db.rateLimitBucket.deleteMany({ where: { windowStart: { lt: new Date(Date.now() - 86_400_000) } } });
    let notifications = 0;
    const gyms = await db.gym.findMany({ where: { status: { in: ["ACTIVE", "TRIAL"] } }, select: { id: true, timezone: true } });
    const expenses = { dues: 0, autoRecorded: 0 };
    for (const gym of gyms) {
      // Repeating bills: next dues on the list, and bills that record themselves on the due day.
      try {
        const r = await db.$transaction((tx) => runExpenseJobs(tx, gym.id, localDate(new Date(), gym.timezone)));
        expenses.dues += r.dues;
        expenses.autoRecorded += r.autoRecorded;
      } catch (error) {
        console.error(JSON.stringify({ job: "expenses", gymId: gym.id, error: error instanceof Error ? error.message : "unknown" }));
      }
      // One transaction per gym, so one gym's failure doesn't block the others.
      try {
        notifications += (await db.$transaction((tx) => generateGymNotifications(tx, gym.id))).created;
      } catch (error) {
        console.error(JSON.stringify({ job: "notifications", gymId: gym.id, error: error instanceof Error ? error.message : "unknown" }));
      }
    }
    let push: object = {};
    try {
      const provider = getPushProvider();
      push = { ...(await deliverPendingPushes(db, provider)), receipts: await checkPushReceipts(db, provider) };
    } catch (error) {
      console.error(JSON.stringify({ job: "push", error: error instanceof Error ? error.message : "unknown" }));
    }
    let liveRooms: object = {};
    try {
      liveRooms = await closeEndedLiveRooms(db);
    } catch (error) {
      console.error(JSON.stringify({ job: "live-rooms", error: error instanceof Error ? error.message : "unknown" }));
    }
    let trialReminders: object = {};
    try {
      trialReminders = await sendSetupReminders(db);
    } catch (error) {
      console.error(JSON.stringify({ job: "trial-reminders", error: error instanceof Error ? error.message : "unknown" }));
    }
    let meta: object = {};
    const graph = metaGraph();
    if (graph) {
      try {
        meta = await runMetaJobs(db, graph);
      } catch (error) {
        console.error(JSON.stringify({ job: "meta", error: error instanceof Error ? error.message : "unknown" }));
      }
    }
    let whatsapp: object = {};
    const wa = whatsappGraph();
    if (wa) {
      try {
        whatsapp = await runWhatsAppJobs(db, wa);
      } catch (error) {
        console.error(JSON.stringify({ job: "whatsapp", error: error instanceof Error ? error.message : "unknown" }));
      }
    }
    let onlinePay: object = {};
    try {
      onlinePay = await runOnlinePayJobs(db);
    } catch (error) {
      console.error(JSON.stringify({ job: "online-pay", error: error instanceof Error ? error.message : "unknown" }));
    }
    console.log(JSON.stringify({ job: "jobs:run", expiredSubscriptions: Number(expired.n), staleRateLimitBuckets: buckets.count, gyms: gyms.length, notificationsCreated: notifications, expenses, push, liveRooms, trialReminders, meta, whatsapp, onlinePay, at: new Date().toISOString() }));
  } finally {
    await db.$disconnect();
  }
}

async function main() {
  if (!process.argv.includes("--watch")) return runOnce();
  console.log("Running jobs every 60 s (Ctrl+C to stop)…");
  for (;;) {
    await runOnce().catch((error: unknown) => console.error("✖ jobs:run failed:", error instanceof Error ? error.message : error));
    await new Promise((r) => setTimeout(r, 60_000));
  }
}

main().catch((error: unknown) => {
  console.error("✖ jobs:run failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
