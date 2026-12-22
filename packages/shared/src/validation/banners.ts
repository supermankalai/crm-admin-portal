import { z } from "zod";
import { BANNER_ACTIONS, BANNER_LIMITS, BANNER_THEMES } from "../domain/banners";

/** The home banner form (web) and its API body. */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .nullish()
    .transform((v) => (v ? v : null));

const id = z.string().trim().min(1).max(40);
const optionalId = id.nullish().transform((v) => v ?? null);
const optionalDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date")
  .or(z.literal(""))
  .nullish()
  .transform((v) => (v ? v : null));

const common = {
  action: z.enum(BANNER_ACTIONS),
  productId: optionalId,
  announcementId: optionalId,
  buttonText: optionalText(BANNER_LIMITS.button),
  startsOn: optionalDate,
  endsOn: optionalDate,
  isActive: z.boolean().default(true),
};

const designed = z.object({
  kind: z.literal("DESIGNED"),
  label: optionalText(BANNER_LIMITS.label),
  title: z.string().trim().min(2, "Add a title").max(BANNER_LIMITS.title, `Use at most ${BANNER_LIMITS.title} characters`),
  subtitle: optionalText(BANNER_LIMITS.subtitle),
  theme: z.enum(BANNER_THEMES),
  ...common,
});

const image = z.object({
  kind: z.literal("IMAGE"),
  altText: z.string().trim().min(2, "Describe the image for people who can't see it").max(BANNER_LIMITS.alt, `Use at most ${BANNER_LIMITS.alt} characters`),
  ...common,
});

export const homeBannerSchema = z
  .discriminatedUnion("kind", [designed, image])
  .superRefine((b, ctx) => {
    if (b.action === "PRODUCT" && !b.productId) ctx.addIssue({ code: "custom", path: ["productId"], message: "Choose a product" });
    if (b.action === "ANNOUNCEMENT" && !b.announcementId) ctx.addIssue({ code: "custom", path: ["announcementId"], message: "Choose an announcement" });
    if (b.startsOn && b.endsOn && b.endsOn < b.startsOn) ctx.addIssue({ code: "custom", path: ["endsOn"], message: "The end date is before the start date" });
  });
export type HomeBannerInput = z.infer<typeof homeBannerSchema>;

export const bannerIdSchema = z.object({ bannerId: id });
export const moveBannerSchema = z.object({ bannerId: id, direction: z.enum(["up", "down"]) });
export const bannerActiveSchema = z.object({ bannerId: id, isActive: z.boolean() });
