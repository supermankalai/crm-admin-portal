import "server-only";
import { LEAD_NOTES } from "@/domain/lead-automation";
import { OPEN_STAGES } from "@/domain/marketing";
import { classifyWaError, isStopWord } from "@/domain/whatsapp";
import type { Prisma } from "@/generated/prisma/client";
import { phoneBlindIndex } from "@/server/crypto";
import { withAnonymous, type Tx } from "@/server/db/context";
import type { OwnerClient } from "@/server/db/owner";
import { AppError, UnauthenticatedError } from "@/server/errors";
import { logger } from "@/server/logger";
import { whatsappConfig } from "@/server/meta/config";
import { verifyMetaSignature } from "@/server/meta/signature";
import type { WhatsAppGraph } from "@/server/whatsapp/graph";
import { addActivity } from "../marketing/shared";
import { applyStop, followUpNow } from "./lead-automation";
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
type Incoming = { from?: string; type?: string; timestamp?: string; text?: { body?: string }; button?: { text?: string }; stop?: boolean; reply?: boolean };

/**
 * What is stored of a "messages" change: delivery statuses without the client's number; STOP with the
 * sender's number only; any other reply as its sender's number and time only, so a lead's reply can be
 * noticed (lead follow-ups part 2). Text, names and media are never kept (null: nothing to store), and
 * the numbers are cleared once handled, or when the event gives up. Only the fields GymPilot acts on are
 * kept; anything else (echoes of the gym's own chats, history, contacts under coexistence) isn't stored.
 */
const ACCOUNT_FIELDS = new Set(["message_template_status_update", "template_category_update", "phone_number_quality_update", "phone_number_name_update", "account_update"]);

function keepOnlyNeeded(field: string | null, value: Record<string, unknown>): Record<string, unknown> | null {
  if (field !== "messages") return field && ACCOUNT_FIELDS.has(field) ? value : null;
  const statuses = ((value.statuses ?? []) as StatusUpdate[]).map((s) => ({
    id: s.id,
    status: s.status,
    timestamp: s.timestamp,
    errors: (s.errors ?? []).map((e) => ({ code: e.code, title: e.title })),
  }));
  const messages = ((value.messages ?? []) as Incoming[])
    .filter((m) => m.from)
    .map((m) => (isStopWord(m.text?.body ?? m.button?.text ?? "") ? { from: m.from, stop: true } : { from: m.from, timestamp: m.timestamp, reply: true }));
  return statuses.length || messages.length ? { statuses, messages } : null;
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
      const failed = attempts >= MAX_ATTEMPTS;
      // Giving up: senders' numbers aren't kept, only the delivery statuses.
      const scrubbed = failed && e.field === "messages" ? { payload: { statuses: ((e.payload ?? {}) as { statuses?: Prisma.JsonArray }).statuses ?? [], messages: [] } } : {};
      await db.whatsAppWebhookEvent.update({
        where: { id: e.id },
        data: { attempts, status: failed ? "FAILED" : "PENDING", lastError: error instanceof Error ? error.message.slice(0, 300) : "unknown", ...scrubbed },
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
      if (!m.from) continue;
      const text = m.text?.body ?? m.button?.text ?? "";
      if (m.stop === true || isStopWord(text)) await optOutByPhone(db, gymId, m.from, now);
      else if (m.reply === true) {
        const at = m.timestamp && /^\d+$/.test(m.timestamp) ? new Date(Number(m.timestamp) * 1000) : now;
        await db.$transaction((tx) => applyReply(tx, gymId, m.from!, at, now));
      }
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

const blindIndexOf = (gymId: string, from: string) => phoneBlindIndex(gymId, `+${from.replace(/\D/g, "")}`);
const REPLY_WINDOW_MS = 30 * 86_400_000;

/**
 * A reply (not STOP) from a lead GymPilot messaged in the last 30 days (design: "Replies"): the most
 * recently messaged open lead with that number is marked replied, its enquiry reminders stop, and it
 * goes on Follow-ups. Further replies count once until staff save a call outcome. Others are ignored.
 */
export async function applyReply(tx: Tx, gymId: string, from: string, at: Date, now: Date): Promise<boolean> {
  const bi = blindIndexOf(gymId, from);
  if (!bi) return false;
  const since = new Date(now.getTime() - REPLY_WINDOW_MS);
  const leads = await tx.lead.findMany({
    where: { gymId, phoneBlindIndex: bi, stage: { in: [...OPEN_STAGES] }, waMessages: { some: { sentAt: { gte: since } } } },
    select: { id: true, waRepliedAt: true, waMessages: { where: { sentAt: { gte: since } }, orderBy: { sentAt: "desc" }, take: 1, select: { sentAt: true } } },
  });
  const lead = leads.sort((a, b) => (b.waMessages[0]?.sentAt?.getTime() ?? 0) - (a.waMessages[0]?.sentAt?.getTime() ?? 0))[0];
  if (!lead) return false;
  if (lead.waRepliedAt) {
    // Already on Follow-ups for a reply: only a call outcome saved since then makes a new reply count.
    const outcomes = await tx.leadActivity.findMany({ where: { gymId, leadId: lead.id, kind: { in: ["CALL", "NOTE"] }, automatic: false, at: { gt: lead.waRepliedAt } }, select: { data: true } });
    if (!outcomes.some((a) => !!(a.data as { outcome?: string } | null)?.outcome)) return false;
  }
  await tx.lead.update({ where: { id: lead.id }, data: { waRepliedAt: at }, select: { id: true } });
  await addActivity(tx, gymId, lead.id, "WHATSAPP_REPLY", { automatic: true, body: LEAD_NOTES.replied });
  await applyStop(tx, gymId, lead.id, "REPLIED", now);
  await followUpNow(tx, gymId, lead.id, LEAD_NOTES.replied, now);
  return true;
}

/** A STOP reply: everyone at the gym with that phone number is switched off, members and leads. */
async function optOutByPhone(db: OwnerClient, gymId: string, from: string, now: Date) {
  const bi = blindIndexOf(gymId, from);
  if (!bi) return;
  const members = await db.member.findMany({ where: { gymId, phoneBlindIndex: bi }, select: { id: true } });
  for (const m of members) {
    await db.member.update({ where: { id: m.id }, data: { whatsappOptIn: false, whatsappOptOutAt: now, whatsappOptOutSource: "STOP_REPLY" } });
    await cancelQueued(db, gymId, { memberId: m.id }, "opted_out");
  }
  const leads = await db.lead.findMany({ where: { gymId, phoneBlindIndex: bi }, select: { id: true } });
  for (const l of leads) {
    await db.$transaction(async (tx) => {
      await tx.lead.update({ where: { id: l.id }, data: { whatsappUpdates: false, waOptOutAt: now }, select: { id: true } });
      await applyStop(tx, gymId, l.id, "OPTED_OUT", now);
      await cancelQueued(tx, gymId, { leadId: l.id }, "opted_out");
    });
  }
}
