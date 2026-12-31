"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Check, Info, Loader2, OctagonAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addDays, formatDate } from "@/domain/dates";
import { discountLimitMinor, discountMinorFromInput, discountProblem } from "@/domain/billing";
import { calculateTax, formatMoney, formatMoneyFigure, minorToMajorInput, parseMajorToMinor } from "@/domain/money";
import { gymBase } from "@/lib/gym-url";
import { cn } from "@/lib/utils";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, upgradeMembershipSchema, type UpgradeMembershipFormValues, type UpgradeMembershipInput } from "@/lib/validation/payments";
import { upgradeMembershipAction } from "../../actions";

type Plan = { id: string; name: string; type: string; priceMinor: number; durationDays: number; classCredits: number | null; maxDiscountPct: number };
type Current = { id: string; planName: string; planPriceMinor: number; paidMinor: number; startDate: string; endDate: string; creditMinor: number; daysLeft: number; basis: "days" | "classes" };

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

export function UpgradeForm({
  gymSlug,
  memberId,
  memberName,
  current,
  plans,
  today,
  currency,
  taxRateBps,
  canExceedDiscount,
}: {
  gymSlug: string;
  memberId: string;
  memberName: string;
  current: Current;
  plans: Plan[];
  today: string;
  currency: string;
  taxRateBps: number;
  canExceedDiscount: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const form = useForm<UpgradeMembershipFormValues, unknown, UpgradeMembershipInput>({
    resolver: zodResolver(upgradeMembershipSchema),
    defaultValues: { membershipId: current.id, planId: plans[0]?.id ?? "", payNow: "full", amount: "", method: "CASH", reference: "", discount: "", discountReason: "" },
  });
  const [discountText, setDiscountText] = useState("");
  const [planId, payNow, method, amount] = useWatch({ control: form.control, name: ["planId", "payNow", "method", "amount"] });
  const plan = plans.find((p) => p.id === planId);
  const figure = (v: number) => formatMoneyFigure(v, currency);
  const money = (v: number) => formatMoney(v, currency);

  const discountMinor = plan ? discountMinorFromInput("amount", discountText, plan.priceMinor) : 0;
  const discount = discountMinor ?? 0;
  const problem = plan && discountMinor !== null ? discountProblem({ priceMinor: plan.priceMinor, discountMinor, maxDiscountPct: plan.maxDiscountPct, canExceed: canExceedDiscount }) : null;
  const limitMinor = plan ? discountLimitMinor(plan.priceMinor, plan.maxDiscountPct) : 0;
  const leftAfterCredit = plan ? plan.priceMinor - current.creditMinor : 0;
  const tooMuch = discount > leftAfterCredit;
  const blocked = discountMinor === null || problem !== null || tooMuch;
  const taxable = plan ? Math.max(leftAfterCredit - discount, 0) : 0;
  const tax = calculateTax(taxable, taxRateBps);
  const total = taxable + tax;
  const partMinor = payNow === "partial" ? parseMajorToMinor(amount ?? "") : null;
  const validTo = plan ? addDays(today, plan.durationDays - 1) : null;

  const submit = form.handleSubmit(() =>
    startTransition(async () => {
      if (blocked) return;
      const r = await upgradeMembershipAction(gymSlug, { ...form.getValues(), discount: discount > 0 ? minorToMajorInput(discount) : "" });
      if (!r.ok) {
        for (const [field, messages] of Object.entries(r.fieldErrors ?? {})) {
          if (messages?.[0]) form.setError(field as keyof UpgradeMembershipFormValues, { message: messages[0] });
        }
        return void toast.error(r.error);
      }
      toast.success(`Upgraded to ${plan?.name}. Invoice INV-${String(r.data.invoiceNumber).padStart(6, "0")}.`);
      router.push(`${gymBase(gymSlug)}/members/${memberId}?tab=memberships`);
    })
  );

  const errors = form.formState.errors;
  const paying =
    total === 0
      ? "Nothing to pay: the credit covers it."
      : payNow === "full"
        ? `Taking ${figure(total)} now by ${PAYMENT_METHOD_LABELS[method ?? "CASH"].toLowerCase()}.`
        : partMinor !== null && partMinor > 0
          ? `Taking ${figure(partMinor)} now by ${PAYMENT_METHOD_LABELS[method ?? "CASH"].toLowerCase()}. ${figure(Math.max(total - partMinor, 0))} goes to Pending payments.`
          : "Enter the amount received now.";

  return (
    <form onSubmit={submit} noValidate className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="divide-y rounded-[22px] border bg-card shadow-card">
        <Section title="Now on">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[16px] bg-muted/50 px-4 py-3.5 text-sm">
            <div className="min-w-0">
              <p className="font-semibold">{current.planName}</p>
              <p className="text-muted-foreground">
                {figure(current.paidMinor)} paid, {formatDate(current.startDate)} to {formatDate(current.endDate)}
              </p>
            </div>
            <div className="ml-auto text-right">
              <p className="type-fig text-xl">{figure(current.creditMinor)}</p>
              <p className="text-xs text-muted-foreground">
                credit for the {current.basis === "classes" ? "classes" : `${current.daysLeft} days`} not used
              </p>
            </div>
          </div>
        </Section>

        <Section title="Upgrade to" description="Only plans that cost more show here. A cheaper plan is picked at renewal.">
          <fieldset className="grid grid-cols-2 gap-3 xl:grid-cols-3">
            <legend className="sr-only">Upgrade to</legend>
            {plans.map((p) => (
              <label
                key={p.id}
                className="group relative grid min-w-0 cursor-pointer content-start gap-1 rounded-[16px] border p-3.5 transition-[border-color,box-shadow] hover:border-foreground/25 has-[:checked]:border-primary has-[:checked]:shadow-[0_0_0_1px_var(--primary)] has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50 sm:p-4"
              >
                <input type="radio" value={p.id} className="sr-only" {...form.register("planId", { onChange: () => setDiscountText("") })} />
                <span className="pr-6 font-semibold">{p.name}</span>
                <span className="type-fig mt-2 text-[1.5rem] sm:text-[1.75rem]">{figure(p.priceMinor)}</span>
                <span className="text-xs text-muted-foreground">{p.classCredits ? `${p.classCredits} classes in ${p.durationDays} days` : `${p.durationDays} days`}</span>
                <span aria-hidden className="absolute top-3.5 right-3.5 grid size-5 place-content-center rounded-full bg-primary text-primary-foreground opacity-0 transition-opacity group-has-[:checked]:opacity-100">
                  <Check className="size-3" strokeWidth={3} />
                </span>
              </label>
            ))}
          </fieldset>
          {plan && validTo && (
            <p className="flex items-center gap-2 text-sm">
              <span className="font-medium">New {plan.name}</span>
              <span className="text-muted-foreground">{formatDate(today)}</span>
              <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
              <span className="text-muted-foreground">{formatDate(validTo)}</span>
            </p>
          )}
        </Section>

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
            <div className="grid gap-1">
              <Label htmlFor="discount" className="sr-only">
                Discount ({currency})
              </Label>
              <Input id="discount" inputMode="decimal" placeholder="0" className="w-36" value={discountText} onChange={(e) => setDiscountText(e.target.value)} aria-invalid={blocked} aria-describedby="discount-note" />
            </div>
            <div className="grid min-w-56 flex-1 gap-1">
              <Label htmlFor="discountReason" className="sr-only">
                Reason for the discount (optional)
              </Label>
              <Input id="discountReason" maxLength={120} placeholder="Reason (optional)" {...form.register("discountReason")} />
            </div>
          </div>
          <div id="discount-note" aria-live="polite">
            {discountMinor === null ? (
              <p className="text-[13px] text-bad-text">Enter the discount like 250 or 250.50.</p>
            ) : tooMuch ? (
              <p className="text-[13px] text-bad-text">The discount can&apos;t be more than what&apos;s left to pay after the credit ({figure(leftAfterCredit)}).</p>
            ) : problem === "above_limit" && plan ? (
              <p className="flex gap-2.5 rounded-[12px] border border-bad/30 bg-bad/5 px-3.5 py-3 text-[13px] text-bad-text">
                <OctagonAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  {plan.maxDiscountPct > 0 ? `More than ${plan.name}’s limit of ${plan.maxDiscountPct}% (${figure(limitMinor)}).` : `${plan.name} allows no discount.`} Ask an owner or manager to do this
                  upgrade.
                </span>
              </p>
            ) : errors.discount ? (
              <p className="text-[13px] text-bad-text">{errors.discount.message}</p>
            ) : null}
          </div>
        </Section>

        <Section title="Payment" description="Take the money now, in full or in part. A part payment leaves the rest in Pending payments.">
          <fieldset className="flex flex-wrap gap-2">
            <legend className="sr-only">Payment now</legend>
            {(
              [
                ["full", "Paid in full now"],
                ["partial", "Part payment now"],
              ] as const
            ).map(([v, label]) => (
              <label key={v} className={chip}>
                <input type="radio" value={v} className="sr-only" {...form.register("payNow")} />
                {label}
              </label>
            ))}
          </fieldset>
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
        </Section>

        <div className="flex gap-2.5 px-5 py-5 text-[13px] text-muted-foreground sm:px-7">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            {current.planName} is marked <strong className="font-semibold text-foreground">Upgraded</strong>, not cancelled, so reports don&apos;t count {memberName} as a member who left.
          </p>
        </div>
      </div>

      <aside aria-label="Bill" className="overflow-hidden rounded-[22px] border bg-card shadow-card lg:sticky lg:top-24">
        <div className="px-6 pt-6">
          <p className="type-label text-muted-foreground">To pay</p>
          <p className="type-fig mt-2 text-[2.75rem]">{figure(total)}</p>
          <p className="mt-2 truncate text-[13px] font-medium">{memberName}</p>
        </div>
        {plan && (
          <dl className="mt-5 border-t border-dashed px-6 py-4 text-sm">
            <div className="flex justify-between gap-3 py-1">
              <dt className="min-w-0 truncate text-muted-foreground">{plan.name}</dt>
              <dd className="tabular-nums">{money(plan.priceMinor)}</dd>
            </div>
            <div className="flex justify-between gap-3 py-1">
              <dt className="text-muted-foreground">Credit for {current.planName}</dt>
              <dd className="tabular-nums font-medium text-good-text">−{money(current.creditMinor)}</dd>
            </div>
            {discount > 0 && (
              <div className="flex justify-between gap-3 py-1">
                <dt className="text-muted-foreground">Discount</dt>
                <dd className={cn("tabular-nums font-medium", blocked ? "text-bad-text" : "text-good-text")}>−{money(discount)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3 py-1">
              <dt className="text-muted-foreground">Tax ({(taxRateBps / 100).toFixed(2)}%)</dt>
              <dd className="tabular-nums">{money(tax)}</dd>
            </div>
            <div className="mt-1 flex justify-between gap-3 border-t pt-2 font-semibold">
              <dt>To pay</dt>
              <dd className="tabular-nums">{money(total)}</dd>
            </div>
          </dl>
        )}
        <div className="grid gap-3 border-t border-dashed px-6 pt-4 pb-6">
          <p aria-live="polite" className="text-[13px] text-muted-foreground">
            {blocked ? "Can't upgrade with this discount." : paying}
          </p>
          <Button type="submit" size="lg" className="w-full" disabled={pending || !plan || blocked}>
            {pending && <Loader2 className="animate-spin" aria-hidden />} {total > 0 ? `Upgrade and take ${figure(payNow === "partial" && partMinor ? partMinor : total)}` : "Upgrade"}
          </Button>
        </div>
      </aside>
    </form>
  );
}
