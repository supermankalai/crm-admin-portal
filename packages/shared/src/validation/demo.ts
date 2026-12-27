import { z } from "zod";
import { normalisePhone } from "../domain/phone";
import { emailSchema } from "./auth";

/** When the person would like us to call: a fixed list, so the console can show it as is. */
export const BEST_TIMES = ["Morning", "Afternoon", "Evening", "Any time"] as const;
export type BestTime = (typeof BEST_TIMES)[number];

/**
 * Book a demo, from the public pages. No account is made: the team calls back to fix a time.
 * The same limits are checked again in the database function that stores it.
 */
export const demoRequestSchema = z.object({
  contactName: z.string().trim().min(2, "Enter your full name").max(80),
  gymName: z.string().trim().min(2, "Enter your gym's name").max(80),
  phone: z
    .string()
    .trim()
    .max(30)
    .refine((v) => normalisePhone(v) !== null, "Enter a mobile number we can reach you on"),
  email: emailSchema,
  city: z.string().trim().min(2, "Enter the city").max(80),
  bestTime: z.enum(BEST_TIMES, "Choose a time to call"),
  message: z
    .string()
    .trim()
    .max(500, "At most 500 characters")
    .transform((v) => (v === "" ? null : v)),
});
export type DemoRequestInput = z.infer<typeof demoRequestSchema>;

/** A platform admin marks a request contacted, or puts it back to new. */
export const DEMO_STATUSES = ["NEW", "CONTACTED"] as const;
export const demoStatusSchema = z.object({
  requestId: z.string().trim().min(1).max(64),
  status: z.enum(DEMO_STATUSES),
});
