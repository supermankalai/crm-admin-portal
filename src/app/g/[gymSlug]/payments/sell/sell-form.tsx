"use client";

import { gymBase } from "@/lib/gym-url";
import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, Check, Loader2, OctagonAlert } from "lucide-react";
import { toast } from "sonner";
import { MemberPicker, type PickedMember } from "@/components/members/member-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addDays, formatDate } from "@/domain/dates";
import { discountLimitMinor, discountMinorFromInput, discountPercentLabel, discountProblem } from "@/domain/billing";
import { calculateTax, formatMoney, formatMoneyFigure, minorToMajorInput, parseMajorToMinor } from "@/domain/money";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, sellMembershipSchema, type SellMembershipFormValues, type SellMembershipInput } from "@/lib/validation/payments";
import { cn } from "@/lib/utils";
import { ExtraTimePicker, extraSummary, NO_EXTRA, type ExtraValue, type PickerOffer } from "@/components/members/extra-time-picker";
import type { OfferAudience } from "@/domain/offers";
import { saleAudienceAction, sellMembershipAction, suggestStartDateAction } from "../actions";

type Plan = { id: string; name: string; type: string; priceMinor: number; durationDays: number; classCredits: number | null; maxDiscountPct: number; allowCustomExtend: boolean; extendMinMonthMinor: number };
type SaleOffer = PickerOffer & { planId: string; audiences: OfferAudience[] };

const TYPE_LABELS: Record<string, string> = { MONTHLY: "Monthly", QUARTERLY: "Quarterly", YEARLY: "Yearly", CLASS_PACK: "Class pack" };
const PAY_NOW = [
  ["full", "Paid in full now"],
  ["partial", "Part payment now"],
  ["none", "Invoice only, pay later"],
] as const;

/** A radio styled as a chip: the input stays in the tab order (arrow keys move between chips). */
const chip =
  "relative inline-flex h-9 cursor-pointer items-center rounded-full border px-3.5 text-[13px] font-semibold text-muted-foreground transition-colors hover:text-foreground has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50";

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="grid gap-4 px-5 py-6 sm:px-7">
      <div>
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {description && <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

export function SellForm({
  gymSlug,
  plans,
  currency,
  taxRateBps,
  today,
  initialMember,
  initialStart,
  initialPlanId,
  canExceedDiscount,
  offers,
  initialAudience,
}: {
  gymSlug: string;
  plans: Plan[];
  currency: string;
  taxRateBps: number;
  today: string;
  initialMember: PickedMember | null;
  initialStart: string;
  /** Preselected plan, e.g. the member's own plan when renewing. */
  initialPlanId?: string;
  /** Owners and managers may give more than a plan's discount limit. */
  canExceedDiscount: boolean;
  /** Offers on now for new members or renewals. */
  offers: SaleOffer[];
  /** New member or renewal, once a member is chosen. */
  initialAudience: OfferAudience | null;
}) {
  const router = useRouter();
  const [member, setMember] = useState<PickedMember | null>(initialMember);
  const [pending, startTransition] = useTransition();
  const form = useForm<SellMembershipFormValues, unknown, SellMembershipInput>({
    resolver: zodResolver(sellMembershipSchema),
    defaultValues: { memberId: initialMember?.id ?? "", planId: initialPlanId ?? plans[0]?.id ?? "", startDate: initialStart, payNow: "full", amount: "", method: "CASH", reference: "", discount: "", discountReason: "" },
  });
  const [audience, setAudience] = useState<OfferAudience | null>(initialAudience);
  const [extra, setExtra] = useState<ExtraValue>(NO_EXTRA);
  const [discountMode, setDiscountMode] = useState<"amount" | "percent">("amount");
  const [discountText, setDiscountText] = useState("");
  const [planId, startDate, payNow, method, amount] = useWatch({ control: form.control, name: ["planId", "startDate", "payNow", "method", "amount"] });
  const plan = plans.find((p) => p.id === planId);
  const discountMinor = plan ? discountMinorFromInput(discountMode, discountText, plan.priceMinor) : 0;
  const discount = discountMinor ?? 0;
  const problem = plan && discountMinor !== null ? discountProblem({ priceMinor: plan.priceMinor, discountMinor, maxDiscountPct: plan.maxDiscountPct, canExceed: canExceedDiscount }) : null;
  const limitMinor = plan ? discountLimitMinor(plan.priceMinor, plan.maxDiscountPct) : 0;
  const overLimit = !!plan && discount > limitMinor && discount <= plan.priceMinor;
  const discountBlocked = discountMinor === null || problem !== null;
  const planOffers = offers.filter((o) => o.planId === planId && (audience ? o.audiences.includes(audience) : true));
  const validToPlan = plan && /^\d{4}-\d{2}-\d{2}$/.test(startDate ?? "") ? addDays(startDate, plan.durationDays - 1) : null;
  const extraInfo = extraSummary(extra, planOffers, plan, validToPlan, canExceedDiscount, currency);
  const extraBlocked = extra.offer !== "" && extraInfo.problem !== null;
  const taxable = plan ? plan.priceMinor - Math.min(discount, plan.priceMinor) + extraInfo.priceMinor : 0;
  const tax = plan ? calculateTax(taxable, taxRateBps) : 0;
  const total = plan ? taxable + tax : 0;
  const switchMode = (mode: "amount" | "percent") => {
    if (mode === discountMode) return;
    if (plan && discountMinor !== null && discount > 0) {
      setDiscountText(mode === "amount" ? minorToMajorInput(discount) : String(Math.round((discount / plan.priceMinor) * 10000) / 100));
    }
    setDiscountMode(mode);
  };
  const money = (v: number) => formatMoney(v, currency);
  const figure = (v: number) => formatMoneyFigure(v, currency);
  const errors = form.formState.errors;
  const partMinor = payNow === "partial" ? parseMajorToMinor(amount ?? "") : null;
  const validTo = extraInfo.newEnd ?? validToPlan;

  const pickMember = (m: PickedMember | null) => {
    setMember(m);
    form.setValue("memberId", m?.id ?? "", { shouldValidate: !!m });
    setAudience(null);
    if (m) {
      startTransition(async () => {
        const [r, a] = await Promise.all([suggestStartDateAction(gymSlug, { memberId: m.id }), saleAudienceAction(gymSlug, { memberId: m.id })]);
        if (r.ok) form.setValue("startDate", r.data);
        if (a.ok) {
          setAudience(a.data);
          // An offer for the other kind of sale no longer applies.
          setExtra((x) => (x.offer && x.offer !== "custom" && !offers.some((o) => o.id === x.offer && o.audiences.includes(a.data)) ? NO_EXTRA : x));
        }
      });
    }
  };

  const submit = form.handleSubmit(() =>
    startTransition(async () => {
      if (discountBlocked || extraBlocked) return;
      // Raw values; the server re-validates (and re-checks the plan's discount limit and the offer).
      const r = await sellMembershipAction(gymSlug, { ...form.getValues(), discount: discount > 0 ? minorToMajorInput(discount) : "", ...extra });
      if (!r.ok) {
        for (const [field, messages] of Object.entries(r.fieldErrors ?? {})) {
          if (messages?.[0]) form.setError(field as keyof SellMembershipFormValues, { message: messages[0] });
        }
        return void toast.error(r.error);
      }
      toast.success(`Membership sold. Invoice INV-${String(r.data.invoiceNumber).padStart(6, "0")}.`);
      router.push(`${gymBase(gymSlug)}/invoices/${r.data.invoiceId}`);
    })
  );

  const paying = discountBlocked
    ? "Can't sell with this discount."
    : extraBlocked
      ? "Fix the extra time first."
    : plan && total === 0
      ? "Nothing to pay. The invoice is marked paid."
      : payNow === "full"
      ? `Paying ${figure(total)} now by ${PAYMENT_METHOD_LABELS[method ?? "CASH"].toLowerCase()}.`
      : payNow === "partial"
        ? partMinor !== null && partMinor > 0
          ? `Paying ${figure(partMinor)} now by ${PAYMENT_METHOD_LABELS[method ?? "CASH"].toLowerCase()}, ${figure(Math.max(total - partMinor, 0))} later.`
          : "Enter the amount received now."
        : "Invoice only. The member pays later.";

  return (
    <form onSubmit={submit} noValidate className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="divide-y rounded-[22px] border bg-card shadow-card">
        <Section title="Member">
          <div className="grid gap-2">
            <MemberPicker gymSlug={gymSlug} value={member} onChange={pickMember} invalid={!!errors.memberId} />
            {errors.memberId && <p className="text-[13px] text-bad-text">Choose a member</p>}
          </div>
        </Section>

        <Section title="Plan" description="Prices are before tax.">
          <fieldset className="grid grid-cols-2 gap-3 xl:grid-cols-3">
            <legend className="sr-only">Plan</legend>
            {plans.map((p) => (
              <label
                key={p.id}
                className="group relative grid min-w-0 cursor-pointer content-start gap-1 rounded-[16px] border p-3.5 sm:p-4 transition-[border-color,box-shadow] hover:border-foreground/25 has-[:checked]:border-primary has-[:checked]:shadow-[0_0_0_1px_var(--primary)] has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50"
              >
                <input
                  type="radio"
                  value={p.id}
                  className="sr-only"
                  {...form.register("planId", {
                    // A rupee discount was for the old plan's price: start the discount again. Offers belong to a plan.
                    onChange: () => {
                      if (discountMode === "amount") setDiscountText("");
                      setExtra((x) => (x.offer === "custom" ? x : NO_EXTRA));
                    },
                  })}
                />
                <span className="text-xs text-muted-foreground">{TYPE_LABELS[p.type] ?? p.type}</span>
                <span className="pr-6 font-semibold">{p.name}</span>
                <span className="type-fig mt-2 text-[1.5rem] sm:text-[1.75rem]">{figure(p.priceMinor)}</span>
                <span className="text-xs text-muted-foreground">{p.classCredits ? `${p.classCredits} classes in ${p.durationDays} days` : `${p.durationDays} days`}</span>
                <span
                  aria-hidden
                  className="absolute top-3.5 right-3.5 grid size-5 place-content-center rounded-full bg-primary text-primary-foreground opacity-0 transition-opacity group-has-[:checked]:opacity-100"
                >
                  <Check className="size-3" strokeWidth={3} />
                </span>
              </label>
            ))}
          </fieldset>
          {errors.planId && <p className="text-[13px] text-bad-text">{errors.planId.message}</p>}
        </Section>

        <Section title="Start date" description="Renewals start the day after the current membership ends.">
          <div className="grid max-w-56 gap-2">
            <Label htmlFor="startDate" className="sr-only">
              Start date
            </Label>
            <Input id="startDate" type="date" min={addDays(today, -7)} max={addDays(today, 90)} {...form.register("startDate")} aria-invalid={!!errors.startDate} />
            {errors.startDate && <p className="text-[13px] text-bad-text">{errors.startDate.message}</p>}
          </div>
        </Section>

        {plan && (planOffers.length > 0 || plan.allowCustomExtend) && (
          <Section
            title="Extra time"
            description={
              audience === "NEW_MEMBERS" ? "Offers for new members joining." : audience === "RENEWALS" ? "Offers for members renewing." : "Choose the member to see only the offers they can get."
            }
          >
            <ExtraTimePicker
              name="sale-extra"
              offers={planOffers}
              plan={plan}
              value={extra}
              onChange={setExtra}
              canGoBelow={canExceedDiscount}
              currency={currency}
              allowNone
              summary={extraInfo}
            />
          </Section>
        )}

        <Section
          title="Discount"
          description={
            plan
              ? plan.maxDiscountPct > 0
                ? `${plan.name} allows up to ${plan.maxDiscountPct}% (${figure(limitMinor)}) off.${canExceedDiscount ? " Owners and managers can give more." : ""}`
                : `${plan.name} allows no discount.${canExceedDiscount ? " Owners and managers can still give one." : ""}`
              : undefined
          }
        >
          <div className="flex flex-wrap items-start gap-3">
            <div role="group" aria-label="Discount in" className="flex rounded-[10px] bg-muted p-0.5">
              {(
                [
                  ["amount", "₹"],
                  ["percent", "%"],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={discountMode === m}
                  aria-label={m === "amount" ? "Discount in rupees" : "Discount in percent"}
                  onClick={() => switchMode(m)}
                  className={cn("h-8 min-w-11 rounded-[8px] text-sm font-semibold transition-colors", discountMode === m ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground")}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="grid gap-1">
              <Label htmlFor="discount" className="sr-only">
                Discount {discountMode === "amount" ? `(${currency})` : "(%)"}
              </Label>
              <Input
                id="discount"
                inputMode="decimal"
                placeholder="0"
                className="w-36"
                value={discountText}
                onChange={(e) => {
                  setDiscountText(e.target.value);
                  form.clearErrors("discount");
                }}
                aria-invalid={discountBlocked}
                aria-describedby="discount-note"
              />
            </div>
            <div className="grid min-w-56 flex-1 gap-1">
              <Label htmlFor="discountReason" className="sr-only">
                Reason for the discount (optional)
              </Label>
              <Input id="discountReason" maxLength={120} placeholder="Reason (optional), e.g. Festival offer" {...form.register("discountReason")} />
            </div>
          </div>
          <div id="discount-note" aria-live="polite">
            {errors.discount && !problem && discountMinor !== null ? (
              <p className="text-[13px] text-bad-text">{errors.discount.message}</p>
            ) : discountMinor === null ? (
              <p className="text-[13px] text-bad-text">{discountMode === "amount" ? "Enter the discount like 250 or 250.50." : "Enter a percentage like 10."}</p>
            ) : problem === "more_than_price" ? (
              <p className="text-[13px] text-bad-text">The discount can&apos;t be more than the plan&apos;s price.</p>
            ) : problem === "above_limit" && plan ? (
              <p className="flex gap-2.5 rounded-[12px] border border-bad/30 bg-bad/5 px-3.5 py-3 text-[13px] text-bad-text">
                <OctagonAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  <strong className="font-semibold">
                    {plan.maxDiscountPct > 0
                      ? `${figure(discount)} (${discountPercentLabel(discount, plan.priceMinor)}) is more than ${plan.name}’s limit of ${plan.maxDiscountPct}% (${figure(limitMinor)}).`
                      : `${plan.name} allows no discount.`}
                  </strong>{" "}
                  {plan.maxDiscountPct > 0 ? `Lower the discount to ${figure(limitMinor)} or less, or ask an owner or manager to sell this one.` : "Ask an owner or manager to sell this one."}
                </span>
              </p>
            ) : overLimit && plan ? (
              <p className="flex gap-2.5 rounded-[12px] border border-warn/40 bg-warn/10 px-3.5 py-3 text-[13px] text-warn-text">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  <strong className="font-semibold">Above {plan.name}’s {plan.maxDiscountPct}% limit.</strong> As an owner or manager you can still sell it. The sale is marked
                  &ldquo;above limit&rdquo; in the audit log.
                </span>
              </p>
            ) : null}
          </div>
        </Section>

        <Section title="Payment">
          <fieldset className="flex flex-wrap gap-2">
            <legend className="sr-only">Payment now</legend>
            {PAY_NOW.map(([v, label]) => (
              <label key={v} className={chip}>
                <input type="radio" value={v} className="sr-only" {...form.register("payNow")} />
                {label}
              </label>
            ))}
          </fieldset>
          {payNow !== "none" && (
            <div className="grid gap-4">
              <fieldset className="flex flex-wrap gap-2">
                <legend className="mb-2 text-sm font-medium">Method</legend>
                {PAYMENT_METHODS.map((m) => (
                  <label key={m} className={chip}>
                    <input type="radio" value={m} className="sr-only" {...form.register("method")} />
                    {PAYMENT_METHOD_LABELS[m]}
                  </label>
                ))}
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                {payNow === "partial" && (
                  <div className="grid content-start gap-2">
                    <Label htmlFor="amount">Amount received ({currency})</Label>
                    <Input id="amount" inputMode="decimal" {...form.register("amount")} aria-invalid={!!errors.amount} />
                    {errors.amount && <p className="text-[13px] text-bad-text">{errors.amount.message}</p>}
                  </div>
                )}
                <div className="grid content-start gap-2">
                  <Label htmlFor="reference">Reference {method === "TRANSFER" ? "" : "(optional)"}</Label>
                  <Input id="reference" placeholder={method === "TRANSFER" ? "UTR or UPI reference" : method === "CARD" ? "POS slip number" : ""} {...form.register("reference")} aria-invalid={!!errors.reference} />
                  {errors.reference && <p className="text-[13px] text-bad-text">{errors.reference.message}</p>}
                </div>
              </div>
            </div>
          )}
        </Section>
      </div>

      <aside aria-label="Summary" className="overflow-hidden rounded-[22px] border bg-card shadow-card lg:sticky lg:top-24">
        <div className="px-6 pt-6">
          <p className="type-label text-muted-foreground">Total</p>
          <p className="type-fig mt-2 text-[2.75rem]">{figure(total)}</p>
          <p className={cn("mt-2 truncate text-[13px]", member ? "font-medium" : "text-muted-foreground")}>{member ? member.name : "No member chosen yet"}</p>
        </div>
        {plan && (
          <dl className="mt-5 border-t border-dashed px-6 py-4 text-sm">
            <div className="flex justify-between gap-3 py-1">
              <dt className="min-w-0 truncate text-muted-foreground">{plan.name}</dt>
              <dd className="tabular-nums">{money(plan.priceMinor)}</dd>
            </div>
            {discount > 0 && discount <= plan.priceMinor && (
              <div className="flex justify-between gap-3 py-1">
                <dt className="text-muted-foreground">Discount ({discountPercentLabel(discount, plan.priceMinor)})</dt>
                <dd className={cn("tabular-nums font-medium", discountBlocked ? "text-bad-text" : "text-good-text")}>−{money(discount)}</dd>
              </div>
            )}
            {extraInfo.label && !extraBlocked && (
              <div className="flex justify-between gap-3 py-1">
                <dt className="min-w-0 truncate text-muted-foreground">{extraInfo.label}</dt>
                <dd className="tabular-nums">{extraInfo.priceMinor > 0 ? money(extraInfo.priceMinor) : "Free"}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3 py-1">
              <dt className="text-muted-foreground">Tax ({(taxRateBps / 100).toFixed(2)}%)</dt>
              <dd className="tabular-nums">{money(tax)}</dd>
            </div>
            <div className="mt-1 flex justify-between gap-3 border-t pt-2 font-semibold">
              <dt>Total</dt>
              <dd className="tabular-nums">{money(total)}</dd>
            </div>
            {validTo && (
              <p className="mt-3 text-xs text-muted-foreground">
                Valid {formatDate(startDate)} to {formatDate(validTo)}
                {plan.classCredits ? `, ${plan.classCredits} classes` : ""}
              </p>
            )}
          </dl>
        )}
        <div className="grid gap-3 border-t border-dashed px-6 pt-4 pb-6">
          <p aria-live="polite" className="text-[13px] text-muted-foreground">
            {paying}
          </p>
          <Button type="submit" size="lg" className="w-full" disabled={pending || !plans.length || discountBlocked || extraBlocked}>
            {pending && <Loader2 className="animate-spin" aria-hidden />} {discountBlocked && problem === "above_limit" ? "Discount above the limit" : "Sell membership"}
          </Button>
        </div>
      </aside>
    </form>
  );
}
