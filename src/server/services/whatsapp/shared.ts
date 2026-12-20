import "server-only";
import { dedupeKey } from "@/domain/notifications";
import { WA_ATTENTION_TEXT } from "@/domain/whatsapp";
import type { Tx } from "@/server/db/context";
import { decryptOptional, encryptField } from "@/server/crypto";
import { AppError, ValidationError } from "@/server/errors";
import { whatsappConfig } from "@/server/meta/config";
import { inAppChannel } from "@/server/notifications";
import type { TenantContext } from "@/server/tenant/types";
import { assertMarketing } from "../marketing/shared";

/**
 * Helpers shared by the WhatsApp services (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md).
 */

/** Runs a database step: inside the gym's tenant transaction on the web, on the owner client in jobs. */
export type WaRunner = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;

/** What a Graph call needs to act for a gym's WhatsApp account. */
export type WaConn = { gymId: string; wabaId: string; token: string };

/** A connection's business token and registration PIN, encrypted and bound to the gym and the row. */
export function whatsappCrypto(gymId: string, connectionId: string) {
  const c = (field: string) => ({ gymId, model: "WhatsAppConnection", field, recordId: connectionId });
  return {
    encToken: (token: string) => encryptField(token, c("token")),
    decToken: (stored: string | null) => decryptOptional(stored, c("token")),
    encPin: (pin: string) => encryptField(pin, c("pin")),
    decPin: (stored: string | null) => decryptOptional(stored, c("pin")),
  };
}

/** A message's details and sent wording, encrypted and bound to the message row. */
export function messageCrypto(gymId: string, messageId: string) {
  const c = (field: string) => ({ gymId, model: "WhatsAppMessage", field, recordId: messageId });
  return {
    encParams: (values: Record<string, string>) => encryptField(JSON.stringify(values), c("params")),
    decParams: (stored: string): Record<string, string> => JSON.parse(decryptOptional(stored, c("params")) ?? "{}") as Record<string, string>,
    encBody: (body: string) => encryptField(body, c("body")),
    decBody: (stored: string | null) => decryptOptional(stored, c("body")),
  };
}

/** The plan includes marketing and this server is set up for WhatsApp. */
export function assertWhatsApp(ctx: TenantContext): void {
  assertMarketing(ctx);
  if (!whatsappConfig()) throw new AppError("WhatsApp isn't set up on this server.", "wa_unavailable", 503);
}

export const CONNECTION_SELECT = {
  id: true,
  gymId: true,
  status: true,
  wabaId: true,
  phoneNumberId: true,
  tokenEnc: true,
} as const;

/** The gym's live connection with its token, or a friendly error. */
export async function requireConnection(tx: Tx, gymId: string): Promise<WaConn & { id: string; phoneNumberId: string; status: string }> {
  const c = await tx.whatsAppConnection.findUnique({ where: { gymId }, select: CONNECTION_SELECT });
  const token = c ? whatsappCrypto(gymId, c.id).decToken(c.tokenEnc) : null;
  if (!c || c.status === "DISCONNECTED" || !token) throw new ValidationError("Connect WhatsApp first.");
  return { id: c.id, gymId, wabaId: c.wabaId, phoneNumberId: c.phoneNumberId, status: c.status, token };
}

/**
 * Tell the gym's owners and managers once (per subject) that WhatsApp needs them: payment, reconnect,
 * or Meta rejected some wording. Goes through the in-app channel (push follows from the inbox).
 */
export async function waAlert(tx: Tx, gymId: string, reason: keyof typeof WA_ATTENTION_TEXT, subject: string, entityId: string | null): Promise<number> {
  const staff = await tx.staffMember.findMany({ where: { gymId, status: "ACTIVE", role: { in: ["OWNER", "MANAGER"] } }, select: { userId: true } });
  return inAppChannel.send(
    tx,
    staff.map(({ userId }) => ({
      gymId,
      recipientUserId: userId,
      type: "WHATSAPP_ATTENTION" as const,
      ...WA_ATTENTION_TEXT[reason],
      entityType: "WhatsAppConnection",
      entityId,
      dedupeKey: dedupeKey("WHATSAPP_ATTENTION", `wa-${reason}:${subject}`, userId),
    }))
  );
}
