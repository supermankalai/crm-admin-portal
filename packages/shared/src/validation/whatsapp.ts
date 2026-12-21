import { z } from "zod";
import { WA_DAYS_BEFORE, WA_KINDS } from "../domain/whatsapp";

/** Forms of the WhatsApp module (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md). */

const metaId = z.string().regex(/^\d{5,25}$/, "Unexpected Meta id");

/** What the Embedded Signup popup hands back to the connect page. */
export const waConnectSchema = z.object({
  code: z.string().min(10).max(2000),
  // Missing when the popup's account message never reached the page: the server asks Meta instead.
  wabaId: metaId.optional().nullable().transform((v) => v ?? null),
  phoneNumberId: metaId.optional().nullable().transform((v) => v ?? null),
  businessId: metaId.optional().nullable().transform((v) => v ?? null),
  coexistence: z.boolean().default(false),
});
export type WaConnectInput = z.infer<typeof waConnectSchema>;

export const waTemplateSchema = z.object({
  kind: z.enum(WA_KINDS),
  body: z.string().max(2000),
  enabled: z.boolean(),
  daysBefore: z.coerce.number().int().min(WA_DAYS_BEFORE.min, `At least ${WA_DAYS_BEFORE.min} day`).max(WA_DAYS_BEFORE.max, `At most ${WA_DAYS_BEFORE.max} days`).optional(),
});
export type WaTemplateInput = z.infer<typeof waTemplateSchema>;

export const waConsentSchema = z.object({ memberId: z.string().min(1).max(64), optIn: z.boolean() });
export type WaConsentInput = z.infer<typeof waConsentSchema>;

export const waBulkConsentSchema = z.object({ confirm: z.literal(true) });
