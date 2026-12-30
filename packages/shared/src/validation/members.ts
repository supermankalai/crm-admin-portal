import { z } from "zod";
import { isDateString } from "../domain/dates";
import { normalisePhone } from "../domain/phone";
import { GENDERS } from "../domain/gender";
import { IMPORT_FIELDS, MAX_IMPORT_ROWS, type ImportRow } from "../domain/member-import";

/** Optional free text: trims, and turns "" into null so "cleared" and "never set" are the same. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .transform((v) => (v === "" ? null : v));

const optionalPhone = z
  .string()
  .trim()
  .max(30)
  .refine((v) => v === "" || normalisePhone(v) !== null, "Enter a valid phone number")
  .transform((v) => (v === "" ? null : v));

const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email address")
  .transform((v) => (v === "" ? null : v));

const optionalDate = z
  .string()
  .trim()
  .refine((v) => v === "" || isDateString(v), "Enter a valid date")
  .refine((v) => v === "" || (v >= "1900-01-01" && v <= new Date().toISOString().slice(0, 10)), "Date of birth must be in the past")
  .transform((v) => (v === "" ? null : v));

const emergencyContact = z
  .object({
    name: optionalText(80),
    phone: optionalPhone,
    relation: optionalText(40),
  })
  .refine((c) => (c.name === null) === (c.phone === null), { message: "Give both a name and a phone number for the emergency contact", path: ["name"] });

/** Fields any member-editing role may change (front desk: these only). */
export const memberContactFields = {
  email: optionalEmail,
  phone: optionalPhone,
  address: optionalText(300),
  emergencyContact,
};

export const memberSchema = z.object({
  firstName: z.string().trim().min(1, "Enter a first name").max(60),
  lastName: z.string().trim().min(1, "Enter a last name").max(60),
  dateOfBirth: optionalDate,
  healthNotes: optionalText(2000),
  /** Optional; only picks the app's default avatar. An empty choice clears it. */
  gender: z.preprocess((v) => (v === "" ? null : v), z.enum(GENDERS).nullable().optional()),
  ...memberContactFields,
  /** The client agreed to WhatsApp messages from the gym. */
  whatsappOptIn: z.boolean().default(false),
});
export type MemberInput = z.infer<typeof memberSchema>;
export type MemberFormValues = z.input<typeof memberSchema>;

// Editing never switches WhatsApp off by leaving the field out: only a value that is sent changes it.
export const memberUpdateSchema = memberSchema.extend({ memberId: z.string().min(1).max(64), whatsappOptIn: z.boolean().optional() });
export const memberContactUpdateSchema = z.object({ memberId: z.string().min(1).max(64), ...memberContactFields });
/** A member updating their own contact details in the app. */
export const memberContactSelfSchema = z.object(memberContactFields);
export type MemberContactFormValues = z.input<typeof memberContactSelfSchema>;

export const memberIdSchema = z.object({ memberId: z.string().min(1).max(64) });

export const memberNoteSchema = z.object({
  memberId: z.string().min(1).max(64),
  body: z.string().trim().min(1, "Write a note").max(2000),
});

export const freezeSchema = z.object({
  membershipId: z.string().min(1).max(64),
  days: z.coerce.number().int("Whole days only").min(1, "At least 1 day").max(365),
});
export const membershipIdSchema = z.object({ membershipId: z.string().min(1).max(64) });
export const cancelMembershipSchema = z.object({
  membershipId: z.string().min(1).max(64),
  reason: z.string().trim().min(3, "Give a reason").max(300),
});

/** "inactive" is everyone who is not active: frozen, expired or with no membership. */
/** nofinger: active members not enrolled on any biometric device (offered only with devices). */
export const MEMBER_STATUS_FILTERS = ["active", "ending", "inactive", "frozen", "expired", "none", "trial", "nofinger", "dues"] as const;
export type MemberStatusFilter = (typeof MEMBER_STATUS_FILTERS)[number];

/** Last visit: no visit in the last 14 or 30 days, or never visited. */
export const MEMBER_LAST_VISIT_FILTERS = ["14", "30", "never"] as const;
export type MemberLastVisitFilter = (typeof MEMBER_LAST_VISIT_FILTERS)[number];
/** Joined: this month, or in the last 90 days. */
export const MEMBER_JOINED_FILTERS = ["month", "90"] as const;
export type MemberJoinedFilter = (typeof MEMBER_JOINED_FILTERS)[number];

/** The members list's search and filters: the page, its live updates and the export read the same ones. */
export const memberListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(MEMBER_STATUS_FILTERS).optional(),
  sort: z.enum(["recent", "name", "number"]).optional(),
  page: z.number().int().min(1).max(100_000).optional(),
  planId: z.string().min(1).max(64).optional(),
  lastVisit: z.enum(MEMBER_LAST_VISIT_FILTERS).optional(),
  joined: z.enum(MEMBER_JOINED_FILTERS).optional(),
  trainerId: z.string().min(1).max(64).optional(),
});
export type MemberListQuery = z.infer<typeof memberListQuerySchema>;

/** Bulk import: the rows the browser read from the file. Each row is validated on the server. */
const importCell = z.string().max(2000).optional();
export const memberImportRowSchema = z.object({
  line: z.number().int().min(1).max(1_000_000),
  ...Object.fromEntries(IMPORT_FIELDS.map((f) => [f, importCell])),
}) as z.ZodType<ImportRow>;
export const memberImportSchema = z.object({
  rows: z.array(memberImportRowSchema).min(1, "The file has no member rows.").max(MAX_IMPORT_ROWS, `Import at most ${MAX_IMPORT_ROWS} members at a time.`),
});
