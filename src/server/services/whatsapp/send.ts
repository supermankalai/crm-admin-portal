import "server-only";
import { localDate, localDateTime, localTime } from "@/domain/dates";
import { normalisePhone } from "@/domain/phone";
import { classifyWaError, fillParams, hideInviteLink, inQuietHours, isLeadKind, renderBody, waRetryAt, WA_KIND_LABEL, WA_KINDS, type WaKind } from "@/domain/whatsapp";
import { Prisma } from "@/generated/prisma/client";
import type { OwnerClient } from "@/server/db/owner";
import { getEnv } from "@/server/env";
import { logger } from "@/server/logger";
import { WhatsAppApiError, type WhatsAppGraph } from "@/server/whatsapp/graph";
import { addActivity, leadCrypto } from "../marketing/shared";
import { memberCrypto } from "../members/shared";
import { cannotMessage, cannotMessageLead } from "./queue";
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

/** Exactly one of memberId and leadId is set (a CHECK constraint). */
type Claimed = { id: string; kind: WaKind; memberId: string | null; leadId: string | null; paramsEnc: string; attempts: number };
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
    RETURNING id, kind::text AS kind, "memberId", "leadId", "paramsEnc", attempts`;
  if (!claimed.length) return;

  const release = async (ids: string[]) => {
    if (ids.length) await db.whatsAppMessage.updateMany({ where: { id: { in: ids }, status: "SENDING" }, data: { status: "QUEUED", sendingAt: null, attempts: { decrement: 1 } } });
  };

  for (let i = 0; i < claimed.length; i++) {
    const m = claimed[i];
    let reachedMeta = false;
    try {
      const stop = await sendOne(db, graph, conn, token, m, now, r, () => {
        reachedMeta = true;
      });
      if (stop === "pause") {
        await release(claimed.slice(i + 1).map((c) => c.id));
        return;
      }
      if (stop === "rate") {
        await release(claimed.slice(i + 1).map((c) => c.id));
        return;
      }
    } catch (error) {
      // Something on our side went wrong with this one message; the rest of the batch still goes.
      logger.error("whatsapp message failed", { gymId, messageId: m.id, error: error instanceof Error ? error.message : "unknown" });
      if (!reachedMeta) {
        await db.whatsAppMessage
          .updateMany({ where: { id: m.id, status: "SENDING" }, data: { status: "FAILED", statusReason: "internal", errorText: error instanceof Error ? error.message.slice(0, 300) : null } })
          .catch(() => undefined);
        r.failed++;
      }
      // Once Meta was called, the row stays SENDING and is later marked unknown_result: never resent.
    }
  }
}

/** Send one claimed message. Returns "pause" or "rate" when the rest of the batch must wait. */
async function sendOne(db: OwnerClient, graph: WhatsAppGraph, conn: Conn, token: string, m: Claimed, now: Date, r: SendResult, calling: () => void): Promise<"pause" | "rate" | null> {
  const { gymId } = conn;
  const leadId = m.leadId;
  const reason = leadId ? (isLeadKind(m.kind) ? await cannotMessageLead(db, gymId, leadId, m.kind) : "internal") : await cannotMessage(db, gymId, m.memberId!, m.kind);
  if (reason) {
    await db.whatsAppMessage.update({ where: { id: m.id }, data: { status: "CANCELLED", statusReason: reason } });
    r.cancelled++;
    return null;
  }
  const [template, raw] = await Promise.all([
    db.whatsAppTemplate.findUniqueOrThrow({ where: { gymId_kind: { gymId, kind: m.kind } }, select: { liveName: true, liveBody: true } }),
    leadId
      ? db.lead.findFirstOrThrow({ where: { id: leadId, gymId }, select: { phoneEnc: true } }).then((l) => leadCrypto(gymId, leadId).decPhone(l.phoneEnc))
      : db.member.findFirstOrThrow({ where: { id: m.memberId!, gymId }, select: { phoneEnc: true } }).then((x) => memberCrypto(gymId, m.memberId!).dec("phone", x.phoneEnc)),
  ]);
  // WhatsApp needs the full international number (digits only).
  const phone = raw ? (normalisePhone(raw)?.slice(1) ?? "") : "";
  const crypto = messageCrypto(gymId, m.id);
  const values = crypto.decParams(m.paramsEnc);
  if (!phone || !template.liveName) {
    await db.whatsAppMessage.update({ where: { id: m.id }, data: { status: "CANCELLED", statusReason: phone ? "no_wording" : "no_phone" } });
    r.cancelled++;
    return null;
  }
  const params = fillParams(m.kind, values);
  // What staff see in the history: the app invite link stays out of it.
  const body = crypto.encBody(renderBody(template.liveBody ?? "", hideInviteLink(values)));
  let messageId: string;
  try {
    calling();
    messageId = (await graph.sendTemplate(conn.phoneNumberId, token, phone, template.liveName, params)).messageId;
  } catch (error) {
    if (!(error instanceof WhatsAppApiError) || error.ambiguous) {
      // No answer we can trust: Meta may have sent it, so it is not tried again.
      await db.whatsAppMessage.update({ where: { id: m.id }, data: { status: "FAILED", statusReason: "unknown_result", errorText: error instanceof Error ? error.message.slice(0, 300) : null } });
      r.failed++;
      return null;
    }
    const kind = classifyWaError(error.code);
    const failure = { errorCode: error.code, errorText: error.message.slice(0, 300) };
    if (kind === "payment" || kind === "auth") {
      // Meta refused before sending: this one waits with the rest.
      await db.whatsAppMessage.update({ where: { id: m.id }, data: { ...failure, status: "QUEUED", sendingAt: null, attempts: { decrement: 1 } } });
      await setConnectionProblem(db, conn, kind === "payment" ? "PAYMENT_NEEDED" : "NEEDS_RECONNECT", `Meta error ${error.code}`, now);
      r.paused++;
      return "pause";
    }
    if ((kind === "rate" || kind === "retry") && m.attempts < MAX_ATTEMPTS) {
      await db.whatsAppMessage.update({ where: { id: m.id }, data: { ...failure, status: "QUEUED", sendingAt: null, nextTryAt: waRetryAt(m.attempts - 1, now) } });
      return kind === "rate" ? "rate" : null;
    }
    await db.whatsAppMessage.update({ where: { id: m.id }, data: { ...failure, status: "FAILED", statusReason: kind } });
    r.failed++;
    if (kind === "template") await refreshLiveTemplate(db, graph, conn, token, template.liveName);
    return null;
  }
  const sent = { status: "SENT" as const, statusReason: null, waMessageId: messageId, templateName: template.liveName, bodyEnc: body, sentAt: now, errorCode: null, errorText: null };
  if (leadId && isLeadKind(m.kind)) {
    // The lead's history shows each automatic message (design: "Where it shows").
    const kind = m.kind;
    await db.$transaction(async (tx) => {
      await tx.whatsAppMessage.update({ where: { id: m.id }, data: sent });
      await addActivity(tx, gymId, leadId, "WHATSAPP_AUTO", { automatic: true, body: `WhatsApp sent automatically: ${WA_KIND_LABEL[kind]}`, data: { kind, messageId: m.id } });
    });
  } else {
    await db.whatsAppMessage.update({ where: { id: m.id }, data: sent });
  }
  r.sent++;
  if (conn.status === "PAYMENT_NEEDED") {
    await db.whatsAppConnection.updateMany({ where: { id: conn.id, status: "PAYMENT_NEEDED" }, data: { status: "CONNECTED", statusReason: null, statusChangedAt: now, pausedUntil: null } });
    conn.status = "CONNECTED";
  }
  return null;
}

/** Meta paused or removed the wording: learn its state so nothing else is sent with it. */
async function refreshLiveTemplate(db: OwnerClient, graph: WhatsAppGraph, conn: Conn, token: string, liveName: string) {
  const wa = { gymId: conn.gymId, wabaId: conn.wabaId, token };
  const found = await graph.getTemplates(conn.wabaId, token, [liveName]).catch(() => null);
  if (found === null) return;
  const t = found.find((x) => x.name === liveName);
  // Not at Meta any more: treat it as deleted.
  await applyTemplateStatus((fn) => fn(db), graph, wa, t ? { name: t.name, status: t.status, category: t.category, rejectedReason: t.rejectedReason } : { name: liveName, status: "DELETED", category: null, rejectedReason: null });
}
