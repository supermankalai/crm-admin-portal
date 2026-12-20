import { z } from "zod";
import { isDateString } from "../domain/dates";
import { LEAD_ACTIVITY_KINDS, LEAD_GOALS, LEAD_SOURCES, LEAD_STAGES, LOST_REASONS, PREFERRED_TIMES, TRIAL_DAYS } from "../domain/marketing";
import { normalisePhone } from "../domain/phone";

/** Forms of the marketing module (staff portal and the public join page). */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .optional()
    .transform((v) => (v ? v : null));

const requiredPhone = z
  .string()
  .trim()
  .max(30)
  .refine((v) => normalisePhone(v) !== null, "Enter a valid phone number");

const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .optional()
  .refine((v) => !v || z.email().safeParse(v).success, "Enter a valid email address")
  .transform((v) => (v ? v : null));

const optionalId = z
  .string()
  .trim()
  .max(40)
  .optional()
  .transform((v) => (v ? v : null));

const leadFields = {
  firstName: z.string().trim().min(1, "Enter a name").max(60),
  lastName: z.string().trim().max(60).optional().transform((v) => v ?? ""),
  phone: requiredPhone,
  email: optionalEmail,
  source: z.enum(LEAD_SOURCES),
  sourceDetail: optionalText(120),
  referredByMemberId: optionalId,
  goal: z.enum(LEAD_GOALS).optional().nullable().transform((v) => v ?? null),
  preferredTime: z.enum(PREFERRED_TIMES).optional().nullable().transform((v) => v ?? null),
  interestedPlanId: optionalId,
  note: optionalText(1000),
  assignedToStaffId: optionalId,
  marketingConsent: z.boolean().default(false),
};

const referralNeedsMember = (v: { source?: string; referredByMemberId?: string | null }) => v.source !== "REFERRAL" || !!v.referredByMemberId;
const referralMessage = { message: "Choose the member who referred them", path: ["referredByMemberId"] };

export const leadInputSchema = z.object(leadFields).refine(referralNeedsMember, referralMessage);
export type LeadInput = z.infer<typeof leadInputSchema>;

export const leadUpdateSchema = z
  .object({ leadId: z.string().min(1), ...leadFields })
  .refine(referralNeedsMember, referralMessage);
export type LeadUpdateInput = z.infer<typeof leadUpdateSchema>;

export const leadIdSchema = z.object({ leadId: z.string().min(1) });

export const moveStageSchema = z.object({ leadId: z.string().min(1), stage: z.enum(LEAD_STAGES) });

export const markLostSchema = z.object({ leadId: z.string().min(1), reason: z.enum(LOST_REASONS), note: optionalText(500) });

export const assignLeadSchema = z.object({ leadId: z.string().min(1), staffId: optionalId });

export const followUpSchema = z.object({
  leadId: z.string().min(1),
  dueAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose a date and time"),
  note: z.string().trim().min(1, "Say what to do").max(200),
});

export const LOGGABLE_KINDS = ["NOTE", "CALL", "WHATSAPP"] as const satisfies readonly (typeof LEAD_ACTIVITY_KINDS)[number][];
export const logActivitySchema = z.object({
  leadId: z.string().min(1),
  kind: z.enum(LOGGABLE_KINDS),
  body: z.string().trim().max(1000).optional().transform((v) => v ?? ""),
});

export const linkMemberSchema = z.object({ leadId: z.string().min(1), memberId: z.string().min(1) });

export const bookTrialSchema = z.object({
  leadId: z.string().min(1),
  startDate: z.string().refine(isDateString, "Choose a date"),
  memberId: optionalId,
  managerOverride: z.boolean().default(false),
});

export const deleteLeadSchema = z.object({ leadId: z.string().min(1), deleteProspect: z.boolean().default(false) });

export const marketingSettingsSchema = z.object({
  joinFormEnabled: z.boolean(),
  trialDays: z.coerce.number().int().min(TRIAL_DAYS.min).max(TRIAL_DAYS.max),
});

/** The public join page. `website` is a honeypot: people never see it, so it must stay empty. */
export const joinFormSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80),
  phone: requiredPhone,
  goal: z.enum(LEAD_GOALS).optional().nullable().transform((v) => v ?? null),
  preferredTime: z.enum(PREFERRED_TIMES).optional().nullable().transform((v) => v ?? null),
  consent: z.boolean().default(false),
  /** "Send me updates on WhatsApp": carried to the member if they join (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md). */
  whatsappUpdates: z.boolean().default(false),
  // Honeypot: accepted here so bots get the normal reply; the service drops any submission that fills it.
  website: z.string().max(200).optional().transform((v) => v ?? ""),
  src: optionalText(40),
  c: optionalText(120),
});
export type JoinFormInput = z.infer<typeof joinFormSchema>;

/** Meta connect (docs/MARKETING_META.md D2): the owner's pick from what Meta returned. Checked again against the pending choice. */
const metaId = z.string().trim().regex(/^\d{1,30}$/, "Choose one of the listed options");
export const metaConnectionSchema = z.object({
  pageId: metaId,
  adAccountId: z.string().trim().regex(/^act_\d{1,30}$/, "Choose one of the listed ad accounts").nullable(),
  datasetId: metaId.nullable(),
});
export const metaDatasetSchema = z.object({ datasetId: metaId });
export const emptySchema = z.object({});
