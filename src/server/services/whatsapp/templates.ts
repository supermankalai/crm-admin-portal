import "server-only";
import { localDate, monthBounds } from "@/domain/dates";
import { WA_CATEGORY, WA_DEFAULT_BODY, WA_KINDS, WA_SAMPLE_VALUES, checkBody, isLeadKind, templateName, type WaKind } from "@/domain/whatsapp";
import type { WaTemplateInput } from "@/lib/validation/whatsapp";
import { recordAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import type { OwnerClient } from "@/server/db/owner";
import { AppError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { WhatsAppApiError, type WhatsAppGraph } from "@/server/whatsapp/graph";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { assertWhatsApp, requireConnection, waAlert, whatsappCrypto, type WaConn, type WaRunner } from "./shared";

/**
 * The messages' wording (design: "Messages and wording"). Each change is a NEW Meta template
 * (gp_<kind>_<n>), so the approved (live) wording keeps sending until Meta approves the new one;
 * then the new one goes live and the old template is deleted. One version waits at a time.
 */

const POLL_EVERY_MS = 10 * 60_000;

const versionOf = (name: string | null | undefined): number => Number(/_(\d+)$/.exec(name ?? "")?.[1] ?? 0);
/** gp_<kind>_<n>: the kind may hold digits and underscores itself (gp_lead_reminder_1_2). */
const kindOf = (name: string): WaKind | null => {
  const k = /^gp_([a-z0-9_]+)_\d+$/.exec(name)?.[1].toUpperCase();
  return k && (WA_KINDS as readonly string[]).includes(k) ? (k as WaKind) : null;
};

export async function ensureTemplateRows(tx: Tx, gymId: string): Promise<void> {
  await tx.whatsAppTemplate.createMany({ data: WA_KINDS.map((kind) => ({ gymId, kind })), skipDuplicates: true });
}

/**
 * At connect: every message gets a live or waiting version. GymPilot templates already approved in
 * the account (a reconnect) are adopted; the rest are submitted with the default wording.
 */
export async function submitDefaultTemplates(run: WaRunner, graph: WhatsAppGraph, conn: WaConn): Promise<void> {
  await run((tx) => ensureTemplateRows(tx, conn.gymId));
  const rows = await run((tx) => tx.whatsAppTemplate.findMany({ where: { gymId: conn.gymId } }));
  await submitRows(run, graph, conn, rows, await graph.getTemplates(conn.wabaId, conn.token, []));
}

/**
 * A gym connected before some messages existed (the lead messages): their rows are added and only
 * those are sent to Meta, switched off. Returns how many rows were added. Meta is asked first, so a
 * failed call adds nothing and the next run tries again.
 */
export async function submitMissingKinds(run: WaRunner, graph: WhatsAppGraph, conn: WaConn): Promise<number> {
  const have = await run((tx) => tx.whatsAppTemplate.count({ where: { gymId: conn.gymId } }));
  if (have >= WA_KINDS.length) return 0;
  const existing = await graph.getTemplates(conn.wabaId, conn.token, []);
  const created = await run((tx) => tx.whatsAppTemplate.createManyAndReturn({ data: WA_KINDS.map((kind) => ({ gymId: conn.gymId, kind })), skipDuplicates: true }));
  if (created.length) await submitRows(run, graph, conn, created, existing);
  return created.length;
}

type TemplateRow = Awaited<ReturnType<Tx["whatsAppTemplate"]["findMany"]>>[number];

async function submitRows(run: WaRunner, graph: WhatsAppGraph, conn: WaConn, rows: TemplateRow[], existing: Awaited<ReturnType<WhatsAppGraph["getTemplates"]>>): Promise<void> {
  for (const row of rows) {
    if (row.liveName || (row.pendingName && row.pendingStatus === "PENDING")) continue;
    const mine = existing.filter((t) => kindOf(t.name) === row.kind).sort((a, b) => versionOf(b.name) - versionOf(a.name));
    const approved = mine.find((t) => t.status === "APPROVED");
    const waiting = mine.find((t) => t.status === "PENDING" && versionOf(t.name) > versionOf(approved?.name));
    if (approved || waiting) {
      // Adopt what Meta already has, with Meta's own wording (ours only if Meta returned none).
      await run((tx) =>
        tx.whatsAppTemplate.update({
          where: { gymId_kind: { gymId: conn.gymId, kind: row.kind } },
          data: {
            ...(approved ? { liveName: approved.name, liveId: approved.id, liveCategory: approved.category, liveVersion: versionOf(approved.name), liveBlocked: false, liveBody: approved.body ?? row.liveBody ?? WA_DEFAULT_BODY[row.kind] } : {}),
            ...(waiting ? { pendingName: waiting.name, pendingId: waiting.id, pendingBody: waiting.body ?? row.pendingBody ?? WA_DEFAULT_BODY[row.kind], pendingStatus: "PENDING", submittedAt: new Date() } : {}),
          },
        })
      );
      continue;
    }
    const next = Math.max(versionOf(row.liveName), versionOf(row.pendingName), ...mine.map((t) => versionOf(t.name))) + 1;
    // One refused message mustn't stop the others; the owner can send it again from its card.
    try {
      await submitVersion(run, graph, conn, row.kind, WA_DEFAULT_BODY[row.kind], next);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      logger.warn("whatsapp: default wording refused", { kind: row.kind, error: error.message });
    }
  }
}

async function submitVersion(run: WaRunner, graph: WhatsAppGraph, conn: WaConn, kind: WaKind, body: string, version: number): Promise<void> {
  const name = templateName(kind, version);
  let created: { id: string };
  try {
    created = await graph.createTemplate(conn.wabaId, conn.token, { name, body, examples: WA_SAMPLE_VALUES, category: WA_CATEGORY[kind] });
  } catch (error) {
    if (error instanceof WhatsAppApiError) throw new AppError(`Meta didn't accept the wording: ${error.message}`, "wa_template", 502);
    throw error;
  }
  await run((tx) =>
    tx.whatsAppTemplate.update({
      where: { gymId_kind: { gymId: conn.gymId, kind } },
      data: { pendingName: name, pendingId: created.id, pendingBody: body, pendingStatus: "PENDING", rejectReason: null, submittedAt: new Date() },
    })
  );
}

/** The owner switches a message, sets "days before", or changes its wording (a new version for Meta). */
export async function saveTemplate(ctx: TenantContext, graph: WhatsAppGraph, input: WaTemplateInput): Promise<{ submitted: boolean; offerWarning: boolean }> {
  assertCan(ctx, "marketing.manage");
  assertWhatsApp(ctx);
  assertWritable(ctx);
  const run: WaRunner = (fn) => inTenant(ctx, fn);
  // Switches and "days before" are GymPilot's own settings; only new wording needs Meta (and the token).
  const row = await run(async (tx) => {
    const c = await tx.whatsAppConnection.findUnique({ where: { gymId: ctx.gym.id }, select: { status: true } });
    if (!c || c.status === "DISCONNECTED") throw new ValidationError("Connect WhatsApp first.");
    await ensureTemplateRows(tx, ctx.gym.id);
    return tx.whatsAppTemplate.findUniqueOrThrow({ where: { gymId_kind: { gymId: ctx.gym.id, kind: input.kind } } });
  });
  const body = input.body.trim();
  const current = (row.pendingStatus === "PENDING" ? row.pendingBody : null) ?? row.liveBody ?? row.pendingBody ?? WA_DEFAULT_BODY[input.kind];
  // A message Meta never got (refused at connect) is sent on Save even with unchanged wording.
  const neverSubmitted = !row.liveName && !row.pendingName;
  const changed = body !== current.trim() || neverSubmitted;
  const check = checkBody(input.kind, body);
  let conn: WaConn | null = null;
  if (changed) {
    if (check.errors.length) throw new ValidationError(check.errors[0], { body: check.errors });
    if (row.pendingStatus === "PENDING") throw new ValidationError("Wait for Meta to review the previous change.", { body: ["Waiting for Meta"] });
    conn = await run((tx) => requireConnection(tx, ctx.gym.id));
  }

  await run(async (tx) => {
    await tx.whatsAppTemplate.update({
      where: { gymId_kind: { gymId: ctx.gym.id, kind: input.kind } },
      data: {
        enabled: input.enabled,
        // Lead messages go only for agreements and bookings after this (design: "Switching off and on").
        ...(input.enabled && !row.enabled ? { enabledAt: new Date() } : {}),
        ...(input.kind === "EXPIRING" && input.daysBefore ? { daysBefore: input.daysBefore } : {}),
      },
    });
    if (!input.enabled) {
      await tx.whatsAppMessage.updateMany({ where: { gymId: ctx.gym.id, kind: input.kind, status: "QUEUED" }, data: { status: "CANCELLED", statusReason: "switched_off" } });
    }
    await recordAudit(tx, ctx, { action: "whatsapp.template_saved", entityType: "WhatsAppTemplate", entityId: input.kind, changes: { kind: input.kind, enabled: input.enabled, daysBefore: input.daysBefore ?? null, changed } });
  });

  if (changed && conn) {
    const next = Math.max(row.liveVersion, versionOf(row.liveName), versionOf(row.pendingName)) + 1;
    await submitVersion(run, graph, conn, input.kind, body, next);
  }
  return { submitted: changed, offerWarning: check.offerWarning };
}

export type TemplateUpdate = { name: string; status: string; category: string | null; rejectedReason: string | null };

/** Meta's verdict on one of the gym's templates (webhook or poll). */
export async function applyTemplateStatus(run: WaRunner, graph: WhatsAppGraph, conn: WaConn, update: TemplateUpdate): Promise<"live" | "rejected" | "blocked" | "unblocked" | "none"> {
  const kind = kindOf(update.name);
  if (!kind) return "none";
  const status = update.status.toUpperCase();
  const where = { gymId_kind: { gymId: conn.gymId, kind } };
  const outcome = await run(async (tx): Promise<{ result: "live" | "rejected" | "blocked" | "unblocked" | "none"; retire?: { name: string; id: string } }> => {
    const row = await tx.whatsAppTemplate.findUnique({ where });
    if (!row) return { result: "none" };
    if (row.pendingName === update.name) {
      if (status === "APPROVED") {
        await tx.whatsAppTemplate.update({
          where,
          data: {
            liveName: row.pendingName,
            liveId: row.pendingId,
            liveBody: row.pendingBody,
            liveCategory: update.category ?? row.liveCategory ?? "UTILITY",
            liveVersion: versionOf(row.pendingName),
            liveBlocked: false,
            pendingName: null,
            pendingId: null,
            pendingBody: null,
            pendingStatus: null,
            rejectReason: null,
            submittedAt: null,
          },
        });
        return { result: "live", retire: row.liveName && row.liveId && row.liveName !== row.pendingName ? { name: row.liveName, id: row.liveId } : undefined };
      }
      if (status === "REJECTED" && row.pendingStatus !== "REJECTED") {
        await tx.whatsAppTemplate.update({ where, data: { pendingStatus: "REJECTED", rejectReason: (update.rejectedReason ?? "Meta didn't give a reason.").slice(0, 300) } });
        const c = await tx.whatsAppConnection.findUnique({ where: { gymId: conn.gymId }, select: { id: true } });
        await waAlert(tx, conn.gymId, "rejected", update.name, c?.id ?? null);
        return { result: "rejected" };
      }
      return { result: "none" };
    }
    if (row.liveName === update.name) {
      const blocked = status === "PAUSED" || status === "DISABLED" || status === "PENDING_DELETION" || status === "DELETED";
      const data = { liveBlocked: blocked, ...(update.category ? { liveCategory: update.category } : {}) };
      await tx.whatsAppTemplate.update({ where, data });
      if (blocked && !row.liveBlocked) {
        const c = await tx.whatsAppConnection.findUnique({ where: { gymId: conn.gymId }, select: { id: true } });
        await waAlert(tx, conn.gymId, "paused", update.name, c?.id ?? null);
      }
      if (blocked !== row.liveBlocked) return { result: blocked ? "blocked" : "unblocked" };
    }
    return { result: "none" };
  });
  if (outcome.retire) {
    await graph.deleteTemplate(conn.wabaId, conn.token, outcome.retire.name, outcome.retire.id).catch((error: unknown) => logger.warn("whatsapp template delete failed", { gymId: conn.gymId, error }));
  }
  return outcome.result;
}

/** Ask Meta about waiting versions (and blocked live ones) — webhooks don't reach an unpublished app. */
export async function pollPendingTemplates(db: OwnerClient, graph: WhatsAppGraph, now = new Date()): Promise<number> {
  const conns = await db.whatsAppConnection.findMany({
    where: { status: { not: "DISCONNECTED" }, tokenEnc: { not: null }, OR: [{ lastTemplatePollAt: null }, { lastTemplatePollAt: { lt: new Date(now.getTime() - POLL_EVERY_MS) } }] },
    select: { id: true, gymId: true, wabaId: true, tokenEnc: true },
  });
  let changed = 0;
  for (const c of conns) {
    const rows = await db.whatsAppTemplate.findMany({ where: { gymId: c.gymId, OR: [{ pendingStatus: "PENDING" }, { liveBlocked: true }] }, select: { pendingName: true, pendingStatus: true, liveName: true, liveBlocked: true } });
    const names = rows.flatMap((r) => [r.pendingStatus === "PENDING" ? r.pendingName : null, r.liveBlocked ? r.liveName : null]).filter((n): n is string => !!n);
    if (!names.length) continue;
    const token = whatsappCrypto(c.gymId, c.id).decToken(c.tokenEnc);
    if (!token) continue;
    const conn = { gymId: c.gymId, wabaId: c.wabaId, token };
    try {
      const found = await graph.getTemplates(c.wabaId, token, names);
      for (const t of found) {
        const r = await applyTemplateStatus((fn) => fn(db), graph, conn, { name: t.name, status: t.status, category: t.category, rejectedReason: t.rejectedReason });
        if (r !== "none") changed++;
      }
      await db.whatsAppConnection.update({ where: { id: c.id }, data: { lastTemplatePollAt: now } });
    } catch (error) {
      logger.warn("whatsapp template poll failed", { gymId: c.gymId, error });
    }
  }
  return changed;
}

export type TemplateView = {
  kind: WaKind;
  enabled: boolean;
  daysBefore: number;
  liveBody: string | null;
  liveCategory: string | null;
  pending: { body: string; status: "PENDING" | "REJECTED"; rejectReason: string | null } | null;
  /** An approved, unblocked version exists, so the message can go out. */
  available: boolean;
  /** Meta never got any version of it (refused at connect); Save sends it. */
  notSubmitted: boolean;
  offerWarning: boolean;
  /** "Enquiries and trials" or "Members" on the WhatsApp page. */
  group: "LEADS" | "MEMBERS";
  /** Sent (reached WhatsApp) this month, in the gym's time zone. */
  sentThisMonth: number;
  /** Queued, waiting for their time or the send step. */
  waiting: number;
};

export async function templateList(ctx: TenantContext, now = new Date()): Promise<TemplateView[]> {
  assertCan(ctx, "leads.view");
  const month = monthBounds(localDate(now, ctx.gym.timezone), ctx.gym.timezone);
  // One transaction = one connection: queries run one after another.
  const [rows, sent, queued] = await inTenant(ctx, async (tx) => [
    await tx.whatsAppTemplate.findMany({ where: { gymId: ctx.gym.id } }),
    await tx.whatsAppMessage.groupBy({ by: ["kind"], where: { sentAt: { gte: month.start, lt: month.end } }, _count: { _all: true } }),
    await tx.whatsAppMessage.groupBy({ by: ["kind"], where: { status: "QUEUED" }, _count: { _all: true } }),
  ] as const);
  const count = (groups: typeof sent, kind: WaKind) => groups.find((g) => g.kind === kind)?._count._all ?? 0;
  const byKind = new Map(rows.map((r) => [r.kind, r]));
  return WA_KINDS.map((kind) => {
    const r = byKind.get(kind);
    const pending = r?.pendingName && r.pendingBody && (r.pendingStatus === "PENDING" || r.pendingStatus === "REJECTED") ? { body: r.pendingBody, status: r.pendingStatus, rejectReason: r.rejectReason } : null;
    const shown = pending?.body ?? r?.liveBody ?? WA_DEFAULT_BODY[kind];
    return {
      kind,
      enabled: r?.enabled ?? false,
      daysBefore: r?.daysBefore ?? 3,
      liveBody: r?.liveBody ?? null,
      liveCategory: r?.liveCategory ?? null,
      pending,
      available: !!r?.liveName && !r.liveBlocked,
      notSubmitted: !!r && !r.liveName && !r.pendingName,
      offerWarning: checkBody(kind, shown).offerWarning,
      group: isLeadKind(kind) ? "LEADS" : "MEMBERS",
      sentThisMonth: count(sent, kind),
      waiting: count(queued, kind),
    };
  });
}
