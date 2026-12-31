"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ExtraTimePicker, extraSummary, NO_EXTRA, type ExtraValue, type PickerOffer } from "@/components/members/extra-time-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/domain/dates";
import { calculateTax, formatMoney, formatMoneyFigure, parseMajorToMinor } from "@/domain/money";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/lib/validation/payments";
import { cn } from "@/lib/utils";
import { extendMembershipAction } from "../../actions";

type Options = {
  member: { name: string; firstName: string };
  membership: { id: string; planName: string; startDate: string; endDate: string; state: string; bonusDays: number };
  plan: { priceMinor: number; durationDays: number; allowCustomExtend: boolean; extendMinMonthMinor: number };
  offers: PickerOffer[];
  canGoBelowMinimum: boolean;
  taxRateBps: number;
};

const PAY_NOW = [
  ["full", "Paid in full now"],
  ["partial", "Part payment now"],
  ["none", "Invoice only, pay later"],
] as const;

const chip =
  "relative inline-flex h-9 cursor-pointer items-center rounded-full border px-3.5 text-[13px] font-semibold text-muted-foreground transition-colors hover:text-foreground has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50";

export function ExtendForm({ gymSlug, options, currency, back }: { gymSlug: string; options: Options; currency: string; back: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [extra, setExtra] = useState<ExtraValue>(options.offers[0] ? { ...NO_EXTRA, offer: options.offers[0].id } : { ...NO_EXTRA, offer: "custom" });
  const [payNow, setPayNow] = useState<"full" | "partial" | "none">("full");
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>("CASH");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const plan = { name: options.membership.planName, ...options.plan };
  const info = extraSummary(extra, options.offers, plan, options.membership.endDate, options.canGoBelowMinimum, currency);
  const tax = calculateTax(info.priceMinor, options.taxRateBps);
  const total = info.priceMinor + tax;
  const figure = (v: number) => formatMoneyFigure(v, currency);
  const part = payNow === "partial" ? parseMajorToMinor(amount) : null;

  const submit = () =>
    startTransition(async () => {
      if (info.problem) return;
      const r = await extendMembershipAction(gymSlug, { membershipId: options.membership.id, ...extra, payNow: total === 0 ? "none" : payNow, amount, method, reference });
      if (!r.ok) {
        setErrors(Object.fromEntries(Object.entries(r.fieldErrors ?? {}).map(([k, v]) => [k, v?.[0] ?? ""])));
        return void toast.error(r.error);
      }
      toast.success(`${options.member.firstName}'s membership now ends ${formatDate(r.data.endDate)}.`);
      router.push(back);
      router.refresh();
    });

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="divide-y rounded-[22px] border bg-card shadow-card">
        <section className="grid gap-1 px-5 py-6 sm:px-7">
          <p className="text-xs text-muted-foreground">{options.member.name}</p>
          <h2 className="text-[15px] font-semibold">{options.membership.planName}</h2>
          <p className="text-[13px] text-muted-foreground">
            {formatDate(options.membership.startDate)} to {formatDate(options.membership.endDate)}
            {options.membership.bonusDays > 0 ? ` · already has ${options.membership.bonusDays} extra days` : ""}
          </p>
        </section>
        <section className="grid gap-4 px-5 py-6 sm:px-7">
          <div>
            <h2 className="text-[15px] font-semibold">Extra time</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">Starts after the last day. A renewal booked after it moves later by the same days.</p>
          </div>
          <ExtraTimePicker
            name="extend-extra"
            offers={options.offers}
            plan={plan}
            value={extra}
            onChange={(v) => {
              setExtra(v);
              setErrors({});
            }}
            canGoBelow={options.canGoBelowMinimum}
            currency={currency}
            allowNone={false}
            summary={info}
          />
          {(errors.offer || errors.extraPrice || errors.extraReason || errors.extraCount) && (
            <p className="text-[13px] text-bad-text">{errors.offer || errors.extraPrice || errors.extraReason || errors.extraCount}</p>
          )}
        </section>
        {total > 0 && (
          <section className="grid gap-4 px-5 py-6 sm:px-7">
            <h2 className="text-[15px] font-semibold">Payment</h2>
            <fieldset className="flex flex-wrap gap-2">
              <legend className="sr-only">Payment now</legend>
              {PAY_NOW.map(([v, label]) => (
                <label key={v} className={chip}>
                  <input type="radio" name="payNow" className="sr-only" checked={payNow === v} onChange={() => setPayNow(v)} />
                  {label}
                </label>
              ))}
            </fieldset>
            {payNow !== "none" && (
              <>
                <fieldset className="flex flex-wrap gap-2">
                  <legend className="mb-2 text-sm font-medium">Method</legend>
                  {PAYMENT_METHODS.map((m) => (
                    <label key={m} className={chip}>
                      <input type="radio" name="method" className="sr-only" checked={method === m} onChange={() => setMethod(m)} />
                      {PAYMENT_METHOD_LABELS[m]}
                    </label>
                  ))}
                </fieldset>
                <div className="grid gap-4 sm:grid-cols-2">
                  {payNow === "partial" && (
                    <div className="grid content-start gap-2">
                      <Label htmlFor="amount">Amount received ({currency})</Label>
                      <Input id="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!errors.amount} />
                      {errors.amount && <p className="text-[13px] text-bad-text">{errors.amount}</p>}
                    </div>
                  )}
                  <div className="grid content-start gap-2">
                    <Label htmlFor="reference">Reference {method === "TRANSFER" ? "" : "(optional)"}</Label>
                    <Input id="reference" value={reference} onChange={(e) => setReference(e.target.value)} aria-invalid={!!errors.reference} />
                    {errors.reference && <p className="text-[13px] text-bad-text">{errors.reference}</p>}
                  </div>
                </div>
              </>
            )}
          </section>
        )}
      </div>

      <aside aria-label="Summary" className="overflow-hidden rounded-[22px] border bg-card shadow-card lg:sticky lg:top-24">
        <div className="px-6 pt-6">
          <p className="type-label text-muted-foreground">New last day</p>
          <p className="type-fig mt-2 text-[2rem]">{info.newEnd && !info.problem ? formatDate(info.newEnd) : formatDate(options.membership.endDate)}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">Was {formatDate(options.membership.endDate)}</p>
        </div>
        <dl className="mt-5 border-t border-dashed px-6 py-4 text-sm">
          <div className="flex justify-between gap-3 py-1">
            <dt className="min-w-0 truncate text-muted-foreground">{info.label ?? "Extra time"}</dt>
            <dd className="tabular-nums">{info.days > 0 && !info.problem ? `+${info.days} days` : "—"}</dd>
          </div>
          <div className="flex justify-between gap-3 py-1">
            <dt className="text-muted-foreground">Price</dt>
            <dd className="tabular-nums">{info.priceMinor > 0 ? formatMoney(info.priceMinor, currency) : "Free"}</dd>
          </div>
          {tax > 0 && (
            <div className="flex justify-between gap-3 py-1">
              <dt className="text-muted-foreground">Tax ({(options.taxRateBps / 100).toFixed(2)}%)</dt>
              <dd className="tabular-nums">{formatMoney(tax, currency)}</dd>
            </div>
          )}
          <div className="mt-1 flex justify-between gap-3 border-t pt-2 font-semibold">
            <dt>Total</dt>
            <dd className="tabular-nums">{figure(total)}</dd>
          </div>
        </dl>
        <div className="grid gap-3 border-t border-dashed px-6 pt-4 pb-6">
          <p aria-live="polite" className={cn("text-[13px]", info.problem ? "text-bad-text" : "text-muted-foreground")}>
            {info.problem
              ? info.problem
              : total === 0
                ? "Free. No invoice is made."
                : payNow === "full"
                  ? `Paying ${figure(total)} now by ${PAYMENT_METHOD_LABELS[method].toLowerCase()}.`
                  : payNow === "partial"
                    ? part !== null && part > 0
                      ? `Paying ${figure(part)} now, ${figure(Math.max(total - part, 0))} later.`
                      : "Enter the amount received now."
                    : "Invoice only. The member pays later."}
          </p>
          <Button size="lg" className="w-full" disabled={pending || !!info.problem} onClick={submit}>
            {pending && <Loader2 className="animate-spin" aria-hidden />} {total > 0 ? `Extend for ${figure(total)}` : "Extend for free"}
          </Button>
        </div>
      </aside>
    </div>
  );
}
