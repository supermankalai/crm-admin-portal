import { z } from "zod";
import { isDateString } from "../domain/dates";
import { FREEZE_REQUEST_LIMITS } from "../domain/membership";
import { normalisePhone } from "../domain/phone";

/** Member app: guest passes and freeze requests. Staff: declining a freeze, the gym's guest pass settings. */

export const FREEZE_REASONS = ["TRAVEL", "MEDICAL", "WORK", "OTHER"] as const;
export type FreezeReason = (typeof FREEZE_REASONS)[number];
export const FREEZE_REASON_LABELS: Record<FreezeReason, string> = { TRAVEL: "Travel", MEDICAL: "Medical", WORK: "Work", OTHER: "Other" };

const optionalNote = z
  .string()
  .trim()
  .max(200, "Use at most 200 characters")
  .nullish()
  .transform((v) => (v ? v : null));

export const guestPassSchema = z.object({
  name: z.string().trim().min(2, "Enter your friend's name").max(60, "Use at most 60 characters"),
  phone: z
    .string()
    .trim()
    .refine((v) => normalisePhone(v) !== null, "Enter a valid WhatsApp number"),
  visitDate: z.string().refine(isDateString, "Choose a day"),
  agreed: z.literal(true, { error: "Your friend must agree to get WhatsApp messages from the gym" }),
});
export type GuestPassInput = z.infer<typeof guestPassSchema>;

export const freezeRequestSchema = z.object({
  startDate: z.string().refine(isDateString, "Choose a day"),
  days: z.number().int().min(1, "Freeze for at least one day").max(FREEZE_REQUEST_LIMITS.maxDays, `Freeze for at most ${FREEZE_REQUEST_LIMITS.maxDays} days`),
  reason: z.enum(FREEZE_REASONS),
  note: optionalNote,
});
export type FreezeRequestInput = z.infer<typeof freezeRequestSchema>;

export const declineFreezeSchema = z.object({ note: z.string().trim().min(2, "Say why, so the member knows").max(200, "Use at most 200 characters") });

export const GUEST_PASS_LIMITS = { maxPerMonth: 10, maxRewardDays: 90 } as const;

export const guestPassSettingsSchema = z.object({
  guestPassEnabled: z.boolean(),
  guestPassesPerMonth: z.number().int().min(1, "At least 1").max(GUEST_PASS_LIMITS.maxPerMonth, `At most ${GUEST_PASS_LIMITS.maxPerMonth}`),
  referralRewardDays: z.number().int().min(0, "0 or more").max(GUEST_PASS_LIMITS.maxRewardDays, `At most ${GUEST_PASS_LIMITS.maxRewardDays} days`),
});
export type GuestPassSettingsInput = z.infer<typeof guestPassSettingsSchema>;
