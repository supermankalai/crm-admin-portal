import "server-only";
import { classifyWaError, isStopWord } from "@/domain/whatsapp";
import type { Prisma } from "@/generated/prisma/client";
import { phoneBlindIndex } from "@/server/crypto";
import { withAnonymous } from "@/server/db/context";
import type { OwnerClient } from "@/server/db/owner";
import { AppError, UnauthenticatedError } from "@/server/errors";
import { logger } from "@/server/logger";
import { whatsappConfig } from "@/server/meta/config";
import { verifyMetaSignature } from "@/server/meta/signature";
import type { WhatsAppGraph } from "@/server/whatsapp/graph";
import { cancelQueued } from "./queue";
import { waAlert, whatsappCrypto } from "./shared";
import { applyTemplateStatus } from "./templates";

/**
 * Meta's WhatsApp webhook (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md, "Webhook").
 * Only signed bodies are read. Each change is stored through app_wa_webhook_store(), which finds the
 * gym by phone number or WhatsApp account; the jobs worker applies them in order.
 */

const MAX_CHANGES = 100;
const MAX_ATTEMPTS = 5;
const PAUSE_MS = 30 * 60_000;
const RANK: Record<string, number> = { SENDING: 0, SENT: 1, DELIVERED: 2, READ: 3 };

type Change = { field?: string; value?: Record<string, unknown> & { metadata?: { phone_number_id?: string } } };
type Body = { object?: string; entry?: { id?: string; changes?: Change[] }[] };

export async function storeWhatsAppWebhook(rawBody: string, signature: string | null): Promise<number> {
  const cfg = whatsappConfig();
  if (!cfg) throw new AppError("WhatsApp isn't set up on this server.", "wa_unavailable", 503);
  if (!verifyMetaSignature(rawBody, signature, cfg.appSecret)) throw new UnauthenticatedError("Invalid webhook signature.", "invalid_signature");
  let body: Body;
  try {
    body = JSON.parse(rawBody) as Body;
  } catch {
    throw new AppError("Invalid body.", "invalid_body", 400);
  }
  if (body.object !== "whatsapp_business_account") return 0;
  const changes = (body.entry ?? []).flatMap((e) => (e.changes ?? []).map((c) => ({ waba: e.id ? String(e.id) : null, field: c.field ?? null, value: c.value ?? {} })));
  let stored = 0;
  for (const c of changes.slice(0, MAX_CHANGES)) {
    const phone = c.value.metadata?.phone_number_id ? String(c.value.metadata.phone_number_id) : null;
    const value = keepOnlyNeeded(c.field, c.value);
    if (!value) continue;
    const [row] = await withAnonymous((tx) =>
      tx.$queryRaw<{ id: string | null }[]>`SELECT app_wa_webhook_store(${phone}, ${c.waba}, ${c.field}, ${JSON.stringify(value)}::jsonb) AS id`
    );
    if (row?.id) stored++;
  }
  return stored;
}

type StatusUpdate = { id?: string; status?: string; timestamp?: string; errors?: { code?: number; title?: string; message?: string }[] };
type Incoming = { from?: string; type?: string; text?: { body?: string }; button?: { text?: string }; stop?: boolean };

/**
 * What is stored of a "messages" change: delivery statuses without the client's number, and STOP
 * replies with the sender's number only. Chat text, names and other replies are never kept (null:
 * nothing to store). Other fields carry no client data and are kept as sent.
 */
function keepOnlyNeeded(field: string | null, value: Record<string, unknown>): Record<string, unknown> | null {
  if (field !== "messages") return value;
  const statuses = ((value.statuses ?? []) as StatusUpdate[]).map((s) => ({
    id: s.id,
    status: s.status,
    timestamp: s.timestamp,
    errors: (s.errors ?? []).map((e) => ({ code: e.code, title: e.title })),
  }));
  const stops = ((value.messages ?? []) as Incoming[]).filter((m) => m.from && isStopWord(m.text?.body ?? m.button?.text ?? "")).map((m) => ({ from: m.from, stop: true }));
  return statuses.length || stops.length ? { statuses, messages: stops } : null;
}

/** Apply stored webhook changes, oldest first. Returns how many were handled. */
export async function processWebhookEvents(db: OwnerClient, graph: WhatsAppGraph | null, now = new Date()): Promise<number> {
  const events = await db.whatsAppWebhookEvent.findMany({ where: { status: "PENDING" }, orderBy: { receivedAt: "asc" }, take: 200 });
  let done = 0;
  for (const e of events) {
    try {
      await applyEvent(db, graph, e.gymId, e.field, (e.payload ?? {}) as Prisma.JsonObject, now);
      // Done: the STOP sender's number isn't kept.
      await db.whatsAppWebhookEvent.update({ where: { id: e.id }, data: { status: "DONE", lastError: null, payload: {} } });
      done++;
    } catch (error) {
      const attempts = e.attempts + 1;
      await db.whatsAppWebhookEvent.update({
        where: { id: e.id },
        data: { attempts, status: attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING", lastError: error instanceof Error ? error.message.slice(0, 300) : "unknown" },
      });
      logger.warn("whatsapp webhook event failed", { gymId: e.gymId, field: e.field, attempts });
    }
  }
  return done;
}

async function applyEvent(db: OwnerClient, graph: WhatsAppGraph | null, gymId: string, field: string, value: Prisma.JsonObject, now: Date) {
  const conn = await db.whatsAppConnection.findUnique({ where: { gymId } });
  if (!conn || conn.status === "DISCONNECTED") return;
  const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : null);

  if (field === "messages") {
    for (const s of (value.statuses ?? []) as StatusUpdate[]) await applyStatus(db, conn, s, now);
    for (const m of (value.messages ?? []) as Incoming[]) {
      const text = m.text?.body ?? m.button?.text ?? "";
      if (m.from && (m.stop === true || isStopWord(text))) await optOutByPhone(db, gymId, m.from, now);
    }
    return;
  }
  if (field === "message_template_status_update") {
    const name = str(value.message_template_name);
    const token = whatsappCrypto(gymId, conn.id).decToken(conn.tokenEnc);
    if (!name || !token || !graph) return;
    await applyTemplateStatus((fn) => fn(db), graph, { gymId, wabaId: conn.wabaId, token }, { name, status: str(value.event) ?? "", category: null, rejectedReason: str(value.reason) });
    return;
  }
  if (field === "template_category_update") {
    const name = str(value.message_template_name);
    const category = str(value.new_category);
    if (name && category) await db.whatsAppTemplate.updateMany({ where: { gymId, liveName: name }, data: { liveCategory: category } });
    return;
  }
  if (field === "phone_number_quality_update") {
    await db.whatsAppConnection.update({ where: { id: conn.id }, data: { limitTier: str(value.current_limit) ?? conn.limitTier, quality: qualityFromEvent(str(value.event)) ?? conn.quality } });
    return;
  }
  if (field === "phone_number_name_update") {
    const decision = str(value.decision);
    const name = str(value.requested_verified_name);
    await db.whatsAppConnection.update({ where: { id: conn.id }, data: { nameStatus: decision, ...(decision === "APPROVED" && name ? { verifiedName: name.slice(0, 200) } : {}) } });
    return;
  }
  if (field === "account_update") {
    const event = str(value.event) ?? "";
    if (/PARTNER_REMOVED|ACCOUNT_DELETED|DISABLED/.test(event)) {
      const changed = await db.whatsAppConnection.updateMany({ where: { id: conn.id, status: { not: "NEEDS_RECONNECT" } }, data: { status: "NEEDS_RECONNECT", statusReason: event.slice(0, 100), statusChangedAt: now } });
      if (changed.count) await waAlert(db, gymId, "reconnect", `${conn.id}:${now.getTime()}`, conn.id);
    }
  }
}

function qualityFromEvent(event: string | null): string | null {
  if (event === "FLAGGED" || event === "DOWNGRADE") return "RED";
  if (event === "UNFLAGGED" || event === "UPGRADE") return "GREEN";
  return null;
}

async function applyStatus(db: OwnerClient, conn: { id: string; gymId: string; status: string }, s: StatusUpdate, now: Date) {
  if (!s.id || !s.status) return;
  const msg = await db.whatsAppMessage.findFirst({ where: { gymId: conn.gymId, waMessageId: s.id }, select: { id: true, status: true } });
  if (!msg) return;
  const at = s.timestamp && /^\d+$/.test(s.timestamp) ? new Date(Number(s.timestamp) * 1000) : now;
  const next = s.status.toUpperCase();
  if (next === "FAILED") {
    if (msg.status === "READ" || msg.status === "FAILED") return;
    const err = s.errors?.[0];
    const code = typeof err?.code === "number" ? err.code : null;
    await db.whatsAppMessage.update({ where: { id: msg.id }, data: { status: "FAILED", statusReason: "meta", errorCode: code, errorText: (err?.message ?? err?.title ?? null)?.slice(0, 300) ?? null } });
    if (classifyWaError(code) === "payment") {
      const changed = await db.whatsAppConnection.updateMany({
        where: { id: conn.id, status: "CONNECTED" },
        data: { status: "PAYMENT_NEEDED", statusReason: `Meta error ${code}`, statusChangedAt: now, pausedUntil: new Date(now.getTime() + PAUSE_MS) },
      });
      if (changed.count) await waAlert(db, conn.gymId, "payment", `${conn.id}:${now.getTime()}`, conn.id);
    }
    return;
  }
  if (!(next in RANK) || !(msg.status in RANK) || RANK[next] <= RANK[msg.status]) return;
  await db.whatsAppMessage.update({
    where: { id: msg.id },
    data: { status: next as "SENT" | "DELIVERED" | "READ", ...(next === "DELIVERED" ? { deliveredAt: at } : {}), ...(next === "READ" ? { readAt: at } : {}) },
  });
}

/** A STOP reply: everyone at the gym with that phone number is switched off. */
async function optOutByPhone(db: OwnerClient, gymId: string, from: string, now: Date) {
  const bi = phoneBlindIndex(gymId, `+${from.replace(/\D/g, "")}`);
  if (!bi) return;
  const members = await db.member.findMany({ where: { gymId, phoneBlindIndex: bi }, select: { id: true } });
  for (const m of members) {
    await db.member.update({ where: { id: m.id }, data: { whatsappOptIn: false, whatsappOptOutAt: now, whatsappOptOutSource: "STOP_REPLY" } });
    await cancelQueued(db, gymId, { memberId: m.id }, "opted_out");
  }
}
