import { z } from "zod";
import { isDateString } from "../domain/dates";
import { CALL_OUTCOMES, FIRST_FOLLOW_UP_NOTE } from "../domain/follow-ups";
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

/** A gym-local date and time, "YYYY-MM-DDTHH:mm" (the server reads it in the gym's time zone). */
export const localDueAt = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose a date and time")
  .refine((v) => isDateString(v.slice(0, 10)) && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.slice(11)), "Choose a date and time");

/** The first follow-up, set with a new lead (web Add lead). */
export const firstFollowUpSchema = z.object({
  dueAt: localDueAt,
  note: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => v || FIRST_FOLLOW_UP_NOTE),
});

export const leadInputSchema = z
  .object({
    ...leadFields,
    /** "Agreed to get WhatsApp messages" (follow-ups part 2). Off unless ticked. */
    whatsappAgreed: z.boolean().default(false),
    followUp: firstFollowUpSchema
      .nullable()
      .optional()
      .transform((v) => v ?? null),
  })
  .refine(referralNeedsMember, referralMessage);
export type LeadInput = z.infer<typeof leadInputSchema>;

/** Where an enquiry on the phone's Add enquiry form came from (a referral needs the member: the web form). */
export const PHONE_ENQUIRY_SOURCES = ["WALK_IN", "PHONE", "INSTAGRAM", "FACEBOOK", "GOOGLE", "OTHER"] as const;

/** The phone's Add enquiry form: a short version of the web Add lead form. */
export const phoneEnquirySchema = z.object({
  firstName: leadFields.firstName,
  lastName: leadFields.lastName,
  phone: leadFields.phone,
  source: z.enum(PHONE_ENQUIRY_SOURCES),
  goal: leadFields.goal,
  note: leadFields.note,
  whatsappAgreed: z.boolean().default(false),
});
export type PhoneEnquiryInput = z.infer<typeof phoneEnquirySchema>;

export const leadUpdateSchema = z
  // whatsappAgreed left out means "unchanged" (an edit from an older page never withdraws an agreement).
  .object({ leadId: z.string().min(1), ...leadFields, whatsappAgreed: z.boolean().optional() })
  .refine(referralNeedsMember, referralMessage);
export type LeadUpdateInput = z.infer<typeof leadUpdateSchema>;

export const leadIdSchema = z.object({ leadId: z.string().min(1) });

export const moveStageSchema = z.object({ leadId: z.string().min(1), stage: z.enum(LEAD_STAGES) });

export const markLostSchema = z.object({ leadId: z.string().min(1), reason: z.enum(LOST_REASONS), note: optionalText(500) });

export const assignLeadSchema = z.object({ leadId: z.string().min(1), staffId: optionalId });

export const followUpSchema = z.object({
  leadId: z.string().min(1),
  dueAt: localDueAt,
  note: z.string().trim().min(1, "Say what to do").max(200),
});

/** What happened on a call (or "Done") and what comes next: a follow-up, a trial day, or Lost. */
export const callOutcomeSchema = z
  .object({
    outcome: z.enum(CALL_OUTCOMES),
    dueAt: localDueAt
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    trialDate: z
      .string()
      .refine(isDateString, "Choose the trial day")
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    note: optionalText(500),
    fromCall: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if ((v.outcome === "TALKED" || v.outcome === "NO_ANSWER" || v.outcome === "BUSY") && !v.dueAt) ctx.addIssue({ code: "custom", path: ["dueAt"], message: "Choose when to call next" });
    if (v.outcome === "TRIAL" && !v.trialDate) ctx.addIssue({ code: "custom", path: ["trialDate"], message: "Choose the trial day" });
  });
export type CallOutcomeInput = z.infer<typeof callOutcomeSchema>;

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
  /** A member's referral code from a shared link (?ref=PRIYA42); ignored unless it matches a member. */
  ref: optionalText(20),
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
