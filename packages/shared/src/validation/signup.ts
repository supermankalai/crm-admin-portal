import { z } from "zod";
import { normalisePhone } from "../domain/phone";
import { slugProblem } from "../domain/slug";
import { emailSchema, newPasswordSchema } from "./auth";

import { CURRENCY_CODES, isTimeZone } from "./settings";

/** Same lists as gym settings, so a gym can always be saved with what it signed up with. */
export const SUPPORTED_CURRENCIES = CURRENCY_CODES;

const timezone = z.string().min(1).refine(isTimeZone, "Choose a valid time zone");

/** Rough gym size and how people found us: fixed lists, so the console can filter and count them. */
export const MEMBERS_RANGES = ["Under 100", "100-300", "300-1000", "1000+"] as const;
export const HEARD_FROM = ["Google search", "Social media", "A friend or colleague", "Another gym owner", "An event", "Other"] as const;

export const gymDetailsSchema = z.object({
  gymName: z.string().trim().min(2, "Enter your gym's name").max(80),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .superRefine((value, ctx) => {
      const problem = slugProblem(value);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    }),
  timezone,
  currency: z.enum(SUPPORTED_CURRENCIES),
  city: z.string().trim().min(2, "Enter the city").max(80),
  membersRange: z.enum(MEMBERS_RANGES, "Choose roughly how many members"),
  locations: z.coerce.number().int("Whole number").min(1, "At least 1").max(500, "At most 500"),
});

/** Who is asking. No password yet: that's set once the request is approved. */
export const requesterSchema = z.object({
  ownerName: z.string().trim().min(2, "Enter your full name").max(80),
  email: emailSchema,
  phone: z
    .string()
    .trim()
    .max(30)
    .refine((v) => normalisePhone(v) !== null, "Enter a mobile number we can reach you on"),
});
/** Signed in: their account's email is used. */
export const requesterSignedInSchema = requesterSchema.omit({ email: true });

export const planChoiceSchema = z.object({
  planCode: z.string().trim().toUpperCase().regex(/^[A-Z_]{2,20}$/, "Choose a plan"),
  heardFrom: z.union([z.enum(HEARD_FROM), z.literal("")]).transform((v) => (v === "" ? null : v)),
  message: z
    .string()
    .trim()
    .max(1000, "At most 1000 characters")
    .transform((v) => (v === "" ? null : v)),
});

/**
 * Asking for a free trial. Nothing is created until a platform admin approves the request; then
 * the requester gets a sign-up link. Signed-in users skip the requester step (their account is used).
 */
export const trialRequestNewUserSchema = gymDetailsSchema.and(requesterSchema).and(planChoiceSchema);
export const trialRequestExistingUserSchema = gymDetailsSchema.and(requesterSignedInSchema).and(planChoiceSchema);

/** "Didn't get the email?" on the request-sent screen. */
export const resendConfirmationSchema = z.object({ requestId: z.string().trim().min(1).max(64) });

/** Platform admin: private notes on a request. */
export const trialNoteSchema = z.object({
  requestId: z.string().trim().min(1).max(64),
  note: z
    .string()
    .trim()
    .max(2000, "At most 2000 characters")
    .transform((v) => (v === "" ? null : v)),
});

const token = z.string().trim().min(20).max(200);

/** Following the approved link: a new owner chooses their password. */
export const completeSignupNewUserSchema = z
  .object({
    token,
    ownerName: z.string().trim().min(2, "Enter your full name").max(80),
    password: newPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match" });

/** Following the approved link while signed in as the requester. */
export const completeSignupExistingUserSchema = z.object({ token });

/** Platform admin: approve or reject a request (the note goes to the requester on rejection). */
export const trialDecisionSchema = z.object({
  requestId: z.string().trim().min(1).max(64),
  note: z
    .string()
    .trim()
    .max(500, "At most 500 characters")
    .transform((v) => (v === "" ? null : v)),
});

export type GymDetailsInput = z.infer<typeof gymDetailsSchema>;
export type RequesterInput = z.input<typeof requesterSchema>;
export type PlanChoiceInput = z.input<typeof planChoiceSchema>;
export type TrialRequestNewUserInput = z.output<typeof trialRequestNewUserSchema>;
export type CompleteSignupFormValues = z.input<typeof completeSignupNewUserSchema>;
