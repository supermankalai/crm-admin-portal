import "server-only";
import { localDate, localDateTime, localTime } from "@/domain/dates";
import { normalisePhone } from "@/domain/phone";
import { classifyWaError, fillParams, inQuietHours, renderBody, waRetryAt, WA_KINDS, type WaKind } from "@/domain/whatsapp";
import { Prisma } from "@/generated/prisma/client";
import type { OwnerClient } from "@/server/db/owner";
import { getEnv } from "@/server/env";
import { logger } from "@/server/logger";
import { WhatsAppApiError, type WhatsAppGraph } from "@/server/whatsapp/graph";
import { memberCrypto } from "../members/shared";
import { cannotMessage } from "./queue";
import { messageCrypto, waAlert, whatsappCrypto } from "./shared";
import { applyTemplateStatus } from "./templates";

/**
 * The jobs worker's sender (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md, "Sending").
 * A message is sent at most once: rows are claimed (SENDING) before the call, and a row left in
 * SENDING by a crash is marked FAILED, never retried.
 */

const BATCH = 50;
const STALE_MS = 10 * 60_000;
const PAUSE_MS = 30 * 60_000;
const MAX_ATTEMPTS = 6;

export type SendResult = { sent: number; failed: number; cancelled: number; expired: number; paused: number };

type Claimed = { id: string; kind: WaKind; memberId: string; paramsEnc: string; attempts: number };
type Conn = { id: string; gymId: string; status: string; wabaId: string; phoneNumberId: string; tokenEnc: string | null; gym: { timezone: string } };

/** The next moment a kind may be sent, from a time inside its quiet hours. */
function nextAllowed(kind: WaKind, now: Date, timeZone: string): Date {
  const from = kind === "EXPIRING" || kind === "EXPIRED" ? 9 : 8;
  const today = localDate(now, timeZone);
  const hour = Number(localTime(now, timeZone).slice(0, 2));
  const day = hour < from ? today : localDate(new Date(now.getTime() + 24 * 3_600_000), timeZone);
  return localDateTime(day, `${String(from).padStart(2, "0")}:00`, timeZone);
}

/** Pause or stop a gym's sending after a payment or sign-in error, and tell its owners once per change. */
async function setConnectionProblem(db: OwnerClient, conn: Conn, status: "PAYMENT_NEEDED" | "NEEDS_RECONNECT", reason: string, now: Date) {
  const changed = await db.whatsAppConnection.updateMany({
    where: { id: conn.id, status: { not: status } },
    data: { status, statusReason: reason, statusChangedAt: now, pausedUntil: status === "PAYMENT_NEEDED" ? new Date(now.getTime() + PAUSE_MS) : null },
  });
  if (changed.count) await waAlert(db, conn.gymId, status === "PAYMENT_NEEDED" ? "payment" : "reconnect", `${conn.id}:${now.getTime()}`, conn.id);
  else if (status === "PAYMENT_NEEDED") await db.whatsAppConnection.update({ where: { id: conn.id }, data: { pausedUntil: new Date(now.getTime() + PAUSE_MS) } });
}

export async function sendDue(db: OwnerClient, graph: WhatsAppGraph, now = new Date()): Promise<SendResult> {
  const r: SendResult = { sent: 0, failed: 0, cancelled: 0, expired: 0, paused: 0 };
  const conns = await db.whatsAppConnection.findMany({
    where: {
      tokenEnc: { not: null },
      OR: [{ status: "CONNECTED" }, { status: "PAYMENT_NEEDED", pausedUntil: { lte: now } }],
      gym: { status: { in: ["ACTIVE", "TRIAL"] }, subscription: { plan: { featureMarketing: true } } },
    },
    select: { id: true, gymId: true, status: true, wabaId: true, phoneNumberId: true, tokenEnc: true, gym: { select: { timezone: true } } },
  });
  for (const conn of conns) {
    try {
      await sendForGym(db, graph, conn, now, r);
    } catch (error) {
      logger.error("whatsapp send failed", { gymId: conn.gymId, error: error instanceof Error ? error.message : "unknown" });
    }
  }
  return r;
}

async function sendForGym(db: OwnerClient, graph: WhatsAppGraph, conn: Conn, now: Date, r: SendResult) {
  const { gymId } = conn;
  const tz = conn.gym.timezone;
  // A send that never finished (the process died): Meta may have it, so it is never tried again.
  r.failed += (
    await db.whatsAppMessage.updateMany({
      where: { gymId, status: "SENDING", sendingAt: { lt: new Date(now.getTime() - STALE_MS) } },
      data: { status: "FAILED", statusReason: "unknown_result" },
    })
  ).count;
  r.expired += (await db.whatsAppMessage.updateMany({ where: { gymId, status: "QUEUED", notAfter: { lt: now } }, data: { status: "EXPIRED", statusReason: "too_late" } })).count;

  // Kinds in their quiet hours wait for the next allowed time; the rest may go now.
  const hour = Number(localTime(now, tz).slice(0, 2));
  const quiet = WA_KINDS.filter((k) => inQuietHours(k, hour));
  for (const kind of quiet) {
    await db.whatsAppMessage.updateMany({ where: { gymId, kind, status: "QUEUED", nextTryAt: { lte: now } }, data: { nextTryAt: nextAllowed(kind, now, tz) } });
  }
  const open = WA_KINDS.filter((k) => !quiet.includes(k));
  if (!open.length) return;

  const token = whatsappCrypto(gymId, conn.id).decToken(conn.tokenEnc);
  if (!token) return;

  // Claim in one statement: concurrent runs never get the same row. (The owner connection has no
  // search_path for the app schema, so the table is named in full.)
  const table = Prisma.raw(`"${getEnv().DATABASE_SCHEMA}"."WhatsAppMessage"`);
  const claimed = await db.$queryRaw<Claimed[]>`
    UPDATE ${table} SET status = 'SENDING', "sendingAt" = ${now}, attempts = attempts + 1, "updatedAt" = now()
     WHERE id IN (
       SELECT id FROM ${table}
        WHERE "gymId" = ${gymId} AND status = 'QUEUED' AND "nextTryAt" <= ${now} AND kind::text = ANY(${open})
        ORDER BY "createdAt"
        LIMIT ${BATCH}
        FOR UPDATE SKIP LOCKED)
       AND status = 'QUEUED'
    RETURNING id, kind::text AS kind, "memberId", "paramsEnc", attempts`;
  if (!claimed.length) return;

  const release = async (ids: string[]) => {
    if (ids.length) await db.whatsAppMessage.updateMany({ where: { id: { in: ids }, status: "SENDING" }, data: { status: "QUEUED", sendingAt: null, attempts: { decrement: 1 } } });
  };

  for (let i = 0; i < claimed.length; i++) {
    const m = claimed[i];
    const reason = await cannotMessage(db, gymId, m.memberId, m.kind);
    if (reason) {
      await db.whatsAppMessage.update({ where: { id: m.id }, data: { status: "CANCELLED", statusReason: reason } });
      r.cancelled++;
      continue;
    }
    const [template, member] = await Promise.all([
      db.whatsAppTemplate.findUniqueOrThrow({ where: { gymId_kind: { gymId, kind: m.kind } }, select: { liveName: true, liveBody: true } }),
      db.member.findFirstOrThrow({ where: { id: m.memberId, gymId }, select: { phoneEnc: true } }),
    ]);
    // WhatsApp needs the full international number (digits only).
    const raw = memberCrypto(gymId, m.memberId).dec("phone", member.phoneEnc);
    const phone = raw ? (normalisePhone(raw)?.slice(1) ?? "") : "";
    const crypto = messageCrypto(gymId, m.id);
    const values = crypto.decParams(m.paramsEnc);
    if (!phone || !template.liveName) {
      await db.whatsAppMessage.update({ where: { id: m.id }, data: { status: "CANCELLED", statusReason: phone ? "no_wording" : "no_phone" } });
      r.cancelled++;
      continue;
    }
    try {
      const { messageId } = await graph.sendTemplate(conn.phoneNumberId, token, phone, template.liveName, fillParams(m.kind, values));
      await db.whatsAppMessage.update({
        where: { id: m.id },
        data: {
          status: "SENT",
          statusReason: null,
          waMessageId: messageId,
          templateName: template.liveName,
          bodyEnc: crypto.encBody(renderBody(template.liveBody ?? "", values)),
          sentAt: now,
          errorCode: null,
          errorText: null,
        },
      });
      r.sent++;
      if (conn.status === "PAYMENT_NEEDED") {
        await db.whatsAppConnection.updateMany({ where: { id: conn.id, status: "PAYMENT_NEEDED" }, data: { status: "CONNECTED", statusReason: null, statusChangedAt: now, pausedUntil: null } });
        conn.status = "CONNECTED";
      }
    } catch (error) {
      if (!(error instanceof WhatsAppApiError)) {
        // No answer we can read: Meta may have sent it, so it is not tried again.
        await db.whatsAppMessage.update({ where: { id: m.id }, data: { status: "FAILED", statusReason: "unknown_result", errorText: error instanceof Error ? error.message.slice(0, 300) : null } });
        r.failed++;
        continue;
      }
      const kind = classifyWaError(error.code);
      const failure = { errorCode: error.code, errorText: error.message.slice(0, 300) };
      if (kind === "payment" || kind === "auth") {
        await release(claimed.slice(i).map((c) => c.id));
        await db.whatsAppMessage.update({ where: { id: m.id }, data: failure });
        await setConnectionProblem(db, conn, kind === "payment" ? "PAYMENT_NEEDED" : "NEEDS_RECONNECT", `Meta error ${error.code}`, now);
        r.paused++;
        return;
      }
      if ((kind === "rate" || kind === "retry") && m.attempts < MAX_ATTEMPTS) {
        await db.whatsAppMessage.update({ where: { id: m.id }, data: { ...failure, status: "QUEUED", sendingAt: null, nextTryAt: waRetryAt(m.attempts - 1, now) } });
        if (kind === "rate") {
          await release(claimed.slice(i + 1).map((c) => c.id));
          return;
        }
        continue;
      }
      await db.whatsAppMessage.update({ where: { id: m.id }, data: { ...failure, status: "FAILED", statusReason: kind } });
      r.failed++;
      if (kind === "template") {
        // Meta paused or removed the wording: learn its state so nothing else is sent with it.
        const found = await graph.getTemplates(conn.wabaId, token, [template.liveName]).catch(() => []);
        for (const t of found) {
          await applyTemplateStatus((fn) => fn(db), graph, { gymId, wabaId: conn.wabaId, token }, { name: t.name, status: t.status, category: t.category, rejectedReason: t.rejectedReason });
        }
      }
    }
  }
}
