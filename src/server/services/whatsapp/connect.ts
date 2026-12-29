import "server-only";
import { randomInt } from "node:crypto";
import { createId } from "@paralleldrive/cuid2";
import type { WaConnectInput } from "@/lib/validation/whatsapp";
import { recordAudit } from "@/server/audit/tenant-audit";
import { AppError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { whatsappConfig } from "@/server/meta/config";
import { assertCan, assertWritable, hasPermission, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { WhatsAppApiError, type WhatsAppGraph } from "@/server/whatsapp/graph";
import { assertMarketing } from "../marketing/shared";
import { assertWhatsApp, whatsappCrypto, type WaRunner } from "./shared";
import { ensureTemplateRows, submitDefaultTemplates } from "./templates";

/**
 * Connecting a gym's own WhatsApp Business number through Meta's Embedded Signup
 * (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md, "Connecting").
 * Nothing is stored until Meta has accepted the number; tokens and the PIN are encrypted.
 */

function guardManage(ctx: TenantContext) {
  assertCan(ctx, "marketing.manage");
  assertWhatsApp(ctx);
  assertWritable(ctx);
}

/** Meta's error as a friendly AppError (the raw message stays in the log). */
function metaFailure(error: unknown, message: string, code: string): never {
  if (error instanceof WhatsAppApiError) {
    logger.warn("whatsapp connect step failed", { code: error.code, status: error.status, step: code });
    throw new AppError(message, code, 502);
  }
  throw error;
}

export async function connectWhatsApp(ctx: TenantContext, graph: WhatsAppGraph, input: WaConnectInput): Promise<{ displayPhone: string; verifiedName: string }> {
  guardManage(ctx);

  // Normally the popup tells us the account and number. If that message was lost, the code alone
  // still works: Meta says what the sign-in shared.
  let token: string | null = null;
  const exchange = async () =>
    (await graph.exchangeCode(input.code).catch((e: unknown) => metaFailure(e, "Meta didn't accept the sign-in. Try Connect again.", "wa_connect"))).accessToken;
  let target = input.wabaId && input.phoneNumberId ? { wabaId: input.wabaId, phoneNumberId: input.phoneNumberId } : null;
  if (!target) {
    token = await exchange();
    const shared = await graph.sharedNumbers(token).catch((e: unknown) => metaFailure(e, "Meta didn't answer. Try Connect again.", "wa_connect"));
    if (shared.length === 0) {
      throw new ValidationError("Meta didn't share a WhatsApp number with GymPilot. Click Connect again and add the gym's phone number in the last step.");
    }
    if (shared.length > 1) {
      throw new ValidationError("Meta shared more than one number. Click Connect again and pick only the gym's number in the last step.");
    }
    target = shared[0];
  }
  const sel = { ...input, wabaId: target.wabaId, phoneNumberId: target.phoneNumberId };

  // Another gym's live connection is hidden by RLS: ask the database before anything goes to Meta.
  const claim = await inTenant(ctx, async (tx) => {
    const r = await tx.$queryRaw<{ claim: string }[]>`SELECT app_wa_claim(${sel.phoneNumberId}, ${sel.wabaId}, ${ctx.gym.id}) AS claim`;
    return r[0]?.claim ?? "phone_taken";
  });
  if (claim === "phone_taken") throw new ValidationError("This WhatsApp number is already connected to another gym.");
  if (claim === "waba_taken") {
    throw new ValidationError("This WhatsApp account is already connected to another gym. Each gym needs its own WhatsApp Business account: create a new one in the Connect window.");
  }

  token ??= await exchange();
  const visible = await graph.canSee(sel.wabaId, sel.phoneNumberId, token).catch((e: unknown) => metaFailure(e, "Meta didn't answer. Try Connect again.", "wa_connect"));
  if (!visible) throw new ValidationError("That WhatsApp number isn't shared with GymPilot. Try Connect again.");

  const existing = await inTenant(ctx, (tx) => tx.whatsAppConnection.findUnique({ where: { gymId: ctx.gym.id } }));
  const id = existing?.id ?? createId();
  const crypto = whatsappCrypto(ctx.gym.id, id);

  await graph.subscribeApp(sel.wabaId, token).catch((e: unknown) => metaFailure(e, "Meta couldn't link this WhatsApp account to GymPilot. Try Connect again.", "wa_connect"));

  // Registration sets the number's two-step PIN; a reconnect of the same number keeps its PIN.
  let pin: string | null = null;
  if (!sel.coexistence) {
    pin = (existing?.phoneNumberId === sel.phoneNumberId ? crypto.decPin(existing.pinEnc) : null) ?? String(randomInt(0, 1_000_000)).padStart(6, "0");
    await graph.register(sel.phoneNumberId, token, pin).catch((e: unknown) =>
      metaFailure(e, "Meta couldn't register this number for sending. Check it in WhatsApp Manager, then try Connect again.", "wa_register")
    );
  }

  const [phone, waba] = await Promise.all([graph.phoneNumber(sel.phoneNumberId, token), graph.wabaInfo(sel.wabaId, token)]).catch((e: unknown) =>
    metaFailure(e, "Meta didn't answer. Try Connect again.", "wa_connect")
  );

  const now = new Date();
  const fields = {
    status: "CONNECTED" as const,
    statusReason: null,
    statusChangedAt: now,
    businessId: sel.businessId,
    wabaId: sel.wabaId,
    phoneNumberId: sel.phoneNumberId,
    displayPhone: phone.displayPhone.slice(0, 40),
    verifiedName: phone.verifiedName.slice(0, 200),
    quality: phone.quality,
    nameStatus: phone.nameStatus,
    limitTier: phone.limitTier,
    currency: waba.currency,
    coexistence: sel.coexistence,
    tokenEnc: crypto.encToken(token),
    pinEnc: pin ? crypto.encPin(pin) : null,
    connectedById: ctx.staffId!,
    connectedAt: now,
    pausedUntil: null,
    lastHealthAt: now,
  };
  await inTenant(ctx, async (tx) => {
    // A different WhatsApp account: its templates are not ours, start the wording over.
    if (existing && existing.wabaId !== sel.wabaId) {
      await tx.whatsAppMessage.updateMany({ where: { gymId: ctx.gym.id, status: "QUEUED" }, data: { status: "CANCELLED", statusReason: "reconnected" } });
      await tx.whatsAppTemplate.deleteMany({ where: { gymId: ctx.gym.id } });
    }
    await tx.whatsAppConnection.upsert({ where: { gymId: ctx.gym.id }, create: { id, gymId: ctx.gym.id, ...fields }, update: fields, select: { id: true } });
    await ensureTemplateRows(tx, ctx.gym.id);
    await recordAudit(tx, ctx, {
      action: existing ? "whatsapp.reconnected" : "whatsapp.connected",
      entityType: "WhatsAppConnection",
      entityId: id,
      changes: { phone: fields.displayPhone, name: fields.verifiedName, coexistence: sel.coexistence },
    });
  });

  // The connection is in place; wording that fails to submit now is offered again on the WhatsApp tab.
  const run: WaRunner = (fn) => inTenant(ctx, fn);
  await submitDefaultTemplates(run, graph, { gymId: ctx.gym.id, wabaId: sel.wabaId, token }).catch((error: unknown) =>
    logger.warn("whatsapp: default wording not submitted at connect", { error: error instanceof Error ? error.message : String(error) })
  );
  return { displayPhone: fields.displayPhone, verifiedName: fields.verifiedName };
}

export async function disconnectWhatsApp(ctx: TenantContext, graph: WhatsAppGraph): Promise<void> {
  assertCan(ctx, "marketing.manage");
  assertWritable(ctx);
  const conn = await inTenant(ctx, (tx) => tx.whatsAppConnection.findUnique({ where: { gymId: ctx.gym.id } }));
  if (!conn || conn.status === "DISCONNECTED") return;
  const token = whatsappCrypto(ctx.gym.id, conn.id).decToken(conn.tokenEnc);
  if (token) await graph.unsubscribeApp(conn.wabaId, token).catch(() => logger.warn("whatsapp: unsubscribe on disconnect failed"));
  await inTenant(ctx, async (tx) => {
    await tx.whatsAppMessage.updateMany({ where: { gymId: ctx.gym.id, status: "QUEUED" }, data: { status: "CANCELLED", statusReason: "disconnected" } });
    // Enquiry sequences end here; reconnecting doesn't restart them (lead follow-ups part 2).
    await tx.lead.updateMany({ where: { gymId: ctx.gym.id, autoStatus: "RUNNING" }, data: { autoStatus: "STOPPED", autoEndReason: "DISCONNECTED", autoEndedAt: new Date() } });
    await tx.whatsAppConnection.update({
      where: { id: conn.id },
      // The PIN stays (encrypted): the number is still registered with it, and reconnecting needs it.
      data: { status: "DISCONNECTED", statusReason: null, statusChangedAt: new Date(), tokenEnc: null, pausedUntil: null },
      select: { id: true },
    });
    await recordAudit(tx, ctx, { action: "whatsapp.disconnected", entityType: "WhatsAppConnection", entityId: conn.id, changes: { phone: conn.displayPhone } });
  });
}

/** The WhatsApp tab's header: connection (never secrets), setup checklist, payment link. */
export async function whatsappStatus(ctx: TenantContext) {
  assertCan(ctx, "leads.view");
  assertMarketing(ctx);
  const configured = whatsappConfig() !== null;
  return inTenant(ctx, async (tx) => {
    const connection = await tx.whatsAppConnection.findUnique({
      where: { gymId: ctx.gym.id },
      select: { status: true, statusReason: true, displayPhone: true, verifiedName: true, quality: true, limitTier: true, coexistence: true, connectedAt: true, wabaId: true },
    });
    const live = { deletedAt: null, prospect: false };
    const setup = {
      paymentNeeded: connection?.status === "PAYMENT_NEEDED",
      anyEnabled: (await tx.whatsAppTemplate.count({ where: { enabled: true } })) > 0,
      consentedMembers: await tx.member.count({ where: { ...live, whatsappOptIn: true } }),
      members: await tx.member.count({ where: live }),
    };
    if (!connection) return { configured, connection: null, setup, managePaymentUrl: null };
    const { wabaId, ...shown } = connection;
    return {
      configured,
      connection: shown,
      setup,
      managePaymentUrl: connection.status === "DISCONNECTED" ? null : `https://business.facebook.com/wa/manage/home/?waba_id=${encodeURIComponent(wabaId)}`,
    };
  });
}

/** For the banner on every marketing page: the connection's state only. */
export async function whatsappConnectionState(ctx: TenantContext): Promise<{ status: string; statusReason: string | null } | null> {
  if (!hasPermission(ctx, "leads.view") || !ctx.plan?.features.marketing) return null;
  return inTenant(ctx, (tx) => tx.whatsAppConnection.findUnique({ where: { gymId: ctx.gym.id }, select: { status: true, statusReason: true } }));
}
