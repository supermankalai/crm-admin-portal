import { z } from "zod";
import { isDateString } from "../domain/dates";
import { parseMajorToMinor } from "../domain/money";
import { normalisePhone } from "../domain/phone";
import { UPGRADE_CREDITS } from "../domain/plan-change";
import { EXTRA_MAX, EXTRA_UNITS } from "../domain/offers";

const id = z.string().trim().min(1).max(64);

const amount = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const minor = parseMajorToMinor(v);
    if (minor === null || minor <= 0) {
      ctx.addIssue({ code: "custom", message: "Enter an amount like 2500 or 2500.50" });
      return z.NEVER;
    }
    return minor;
  });

export const PAYMENT_METHODS = ["CASH", "CARD", "TRANSFER"] as const;
export const PAYMENT_METHOD_LABELS: Record<(typeof PAYMENT_METHODS)[number], string> = { CASH: "Cash", CARD: "Card", TRANSFER: "Bank transfer / UPI" };

/** Every method a payment can have, for display: desk methods plus payments members made in the app. */
export const ALL_PAYMENT_METHOD_LABELS: Record<(typeof PAYMENT_METHODS)[number] | "ONLINE", string> = { ...PAYMENT_METHOD_LABELS, ONLINE: "Online (Razorpay)" };

/** Who recorded a payment: the staff member, or the member themselves for online payments. */
export const ONLINE_RECORDED_BY = "Member (online)";

const reference = z
  .string()
  .trim()
  .max(80)
  .transform((v) => (v === "" ? null : v));

const paymentFields = {
  method: z.enum(PAYMENT_METHODS),
  reference,
};

export const recordPaymentSchema = z
  .object({ invoiceId: id, amount, ...paymentFields })
  .refine((p) => p.method !== "TRANSFER" || p.reference !== null, { path: ["reference"], message: "Add the transfer / UPI reference" });

/** Paying at the desk while selling: in full, part, or later. */
const payAtSaleFields = {
  payNow: z.enum(["full", "partial", "none"]),
  amount: z.string().trim(),
  ...paymentFields,
};
const saleFields = {
  ...payAtSaleFields,
  /** Rupees off the plan's price; empty or left out (the phone app) is none. */
  discount: z.string().trim().default(""),
  discountReason: z.string().trim().max(120).default(""),
};

type PayValues = { payNow: "full" | "partial" | "none"; amount: string; method: string; reference: string | null };

function checkPayment(v: PayValues, ctx: z.RefinementCtx) {
  if (v.payNow === "partial") {
    const minor = parseMajorToMinor(v.amount);
    if (minor === null || minor <= 0) ctx.addIssue({ code: "custom", path: ["amount"], message: "Enter the amount received" });
  }
  if (v.payNow !== "none" && v.method === "TRANSFER" && v.reference === null) {
    ctx.addIssue({ code: "custom", path: ["reference"], message: "Add the transfer / UPI reference" });
  }
}

function checkSale(v: PayValues & { discount: string }, ctx: z.RefinementCtx) {
  checkPayment(v, ctx);
  if (v.discount !== "" && parseMajorToMinor(v.discount) === null) {
    ctx.addIssue({ code: "custom", path: ["discount"], message: "Enter the discount like 250 or 250.50" });
  }
}

const amountMinorOf = (v: PayValues) => (v.payNow === "partial" ? (parseMajorToMinor(v.amount) as number) : null);

type SaleOutput<T> = Omit<T, "discount" | "discountReason"> & { amountMinor: number | null; discountMinor: number; discountReason: string | null };

function toSale<T extends PayValues & { discount: string; discountReason: string }>({ discount, discountReason, ...v }: T): SaleOutput<T> {
  return {
    ...v,
    amountMinor: amountMinorOf(v),
    discountMinor: discount === "" ? 0 : (parseMajorToMinor(discount) as number),
    discountReason: discountReason === "" ? null : discountReason,
  };
}

/**
 * Extra time: none, one of the plan's offers (its id), or custom (count, unit and price). Left out
 * (older phone apps) is none.
 */
const extraFields = {
  offer: z.string().trim().max(64).default(""),
  extraCount: z.string().trim().default(""),
  extraUnit: z.enum(EXTRA_UNITS).default("DAYS"),
  extraPrice: z.string().trim().default(""),
  extraReason: z.string().trim().max(200).default(""),
};
type ExtraValues = { offer: string; extraCount: string; extraUnit: (typeof EXTRA_UNITS)[number]; extraPrice: string; extraReason: string };

function checkExtra(v: ExtraValues, ctx: z.RefinementCtx) {
  if (v.offer !== "custom") return;
  const n = Number(v.extraCount);
  if (!Number.isInteger(n) || n < 1 || n > EXTRA_MAX[v.extraUnit]) {
    ctx.addIssue({ code: "custom", path: ["extraCount"], message: `Enter 1 to ${EXTRA_MAX[v.extraUnit]}` });
  }
  if (v.extraPrice !== "" && parseMajorToMinor(v.extraPrice) === null) {
    ctx.addIssue({ code: "custom", path: ["extraPrice"], message: "Enter the price like 500, or 0 for free" });
  }
}

export type ExtraChoice = { kind: "none" } | { kind: "offer"; offerId: string } | { kind: "custom"; count: number; unit: (typeof EXTRA_UNITS)[number]; priceMinor: number; reason: string | null };

function toExtra({ offer, extraCount, extraUnit, extraPrice, extraReason }: ExtraValues): ExtraChoice {
  if (offer === "") return { kind: "none" };
  if (offer !== "custom") return { kind: "offer", offerId: offer };
  return { kind: "custom", count: Number(extraCount), unit: extraUnit, priceMinor: extraPrice === "" ? 0 : (parseMajorToMinor(extraPrice) as number), reason: extraReason === "" ? null : extraReason };
}

export const sellMembershipSchema = z
  .object({
    memberId: id,
    planId: id,
    startDate: z.string().trim().refine(isDateString, "Choose a start date"),
    ...saleFields,
    ...extraFields,
  })
  .superRefine((v, ctx) => {
    checkSale(v, ctx);
    checkExtra(v, ctx);
  })
  .transform(({ offer, extraCount, extraUnit, extraPrice, extraReason, ...v }) => ({ ...toSale(v), extra: toExtra({ offer, extraCount, extraUnit, extraPrice, extraReason }) }));

/** Extend a membership someone already has: an offer for extending, or custom extra time. */
export const extendMembershipSchema = z
  .object({ membershipId: id, ...extraFields, offer: z.string().trim().min(1, "Choose an offer or custom extra time").max(64), ...payAtSaleFields })
  .superRefine((v, ctx) => {
    checkExtra(v, ctx);
    checkPayment(v, ctx);
  })
  .transform(({ offer, extraCount, extraUnit, extraPrice, extraReason, ...v }) => ({
    ...v,
    amountMinor: amountMinorOf(v),
    extra: toExtra({ offer, extraCount, extraUnit, extraPrice, extraReason }) as Exclude<ExtraChoice, { kind: "none" }>,
  }));
export type ExtendMembershipInput = z.output<typeof extendMembershipSchema>;
export type ExtendMembershipFormValues = z.input<typeof extendMembershipSchema>;

/**
 * Upgrade to a plan that costs more. Some money is taken now ("pay later" is not offered): an unpaid
 * upgrade invoice could be voided, which would leave the member with neither plan.
 */
export const upgradeMembershipSchema = z
  .object({ membershipId: id, planId: id, credit: z.enum(UPGRADE_CREDITS).default("UNUSED_DAYS"), ...saleFields, payNow: z.enum(["full", "partial"]) })
  .superRefine(checkSale)
  .transform(toSale);
export type UpgradeMembershipInput = z.output<typeof upgradeMembershipSchema>;
export type UpgradeMembershipFormValues = z.input<typeof upgradeMembershipSchema>;

const personName = (what: string) => z.string().trim().min(1, `Enter a ${what}`).max(60);

/** Hand a membership's days left to someone else, an existing member or a new person. */
export const transferMembershipSchema = z
  .object({
    membershipId: id,
    to: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("member"), memberId: id }),
      z.object({
        kind: z.literal("new"),
        firstName: personName("first name"),
        lastName: personName("last name"),
        phone: z
          .string()
          .trim()
          .refine((v) => normalisePhone(v) !== null, "Enter a valid mobile number"),
        whatsappOptIn: z.boolean().default(false),
      }),
    ]),
    feePaidBy: z.enum(["giver", "receiver"]),
    ...payAtSaleFields,
    agreed: z.literal(true, { error: "Both people need to agree to the transfer" }),
  })
  .superRefine(checkPayment)
  .transform((v) => ({ ...v, amountMinor: amountMinorOf(v) }));
export type TransferMembershipInput = z.output<typeof transferMembershipSchema>;
export type TransferMembershipFormValues = z.input<typeof transferMembershipSchema>;

export const refundSchema = z.object({
  paymentId: id,
  amount,
  reason: z.string().trim().min(3, "Give a reason").max(300),
  cancelMembership: z.boolean().default(false),
});

export const voidInvoiceSchema = z.object({ invoiceId: id, reason: z.string().trim().min(3, "Give a reason").max(300) });

/** Discount fields are optional for callers that build the input themselves (tests, older code). */
export type SellMembershipInput = Omit<z.output<typeof sellMembershipSchema>, "discountMinor" | "discountReason" | "extra"> & { discountMinor?: number; discountReason?: string | null; extra?: ExtraChoice };
export type SellMembershipFormValues = z.input<typeof sellMembershipSchema>;
