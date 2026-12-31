"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Check, ChevronDown, Info, Loader2, OctagonAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addDays, diffDays, formatDate } from "@/domain/dates";
import { discountLimitMinor, discountMinorFromInput, discountProblem } from "@/domain/billing";
import { calculateTax, formatMoney, formatMoneyFigure, minorToMajorInput, parseMajorToMinor } from "@/domain/money";
import type { UpgradeCreditWay } from "@/domain/plan-change";
import { gymBase } from "@/lib/gym-url";
import { cn } from "@/lib/utils";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, upgradeMembershipSchema, type UpgradeMembershipFormValues, type UpgradeMembershipInput } from "@/lib/validation/payments";
import { upgradeMembershipAction } from "../../actions";

type Preview = { creditMinor: number; startDate: string; endDate: string; classCredits: number | null; problem: string | null };
type Plan = { id: string; name: string; type: string; priceMinor: number; durationDays: number; classCredits: number | null; maxDiscountPct: number; ways: Partial<Record<UpgradeCreditWay, Preview>> };
type Current = {
  id: string;
  planName: string;
  planPriceMinor: number;
  paidMinor: number;
  startDate: string;
  endDate: string;
  paidDays: number;
  classCredits: number | null;
  classesLeft: number | null;
  creditMinor: number;
  daysLeft: number;
  basis: "days" | "classes";
};
type Way = { way: UpgradeCreditWay; label: string; managersOnly: boolean };

const WAY_LINES: Record<UpgradeCreditWay, (c: Current, paid: string) => string> = {
  UNUSED_DAYS: (c) => `Starts today. Only the ${c.basis === "classes" ? "classes" : `${c.daysLeft} days`} not used on ${c.planName} come off the price.`,
  FROM_START: (c, paid) => `Counts from ${formatDate(c.startDate)}, the day ${c.planName} started. All of ${paid} comes off.`,
  FULL: (c, paid) => `Starts today. All of ${paid} comes off, so the days used are free.`,
};

/** The sum behind one way, step by step, for the ⓘ panel. */
function sumSteps(way: UpgradeCreditWay, c: Current, plan: Plan, p: Preview, figure: (v: number) => string, today: string) {
  const used = Math.max(c.paidDays - c.daysLeft, 0);
  const noFreezes = c.paidDays === diffDays(c.startDate, c.endDate) + 1;
  const usedRange = noFreezes && used > 0 ? ` (${formatDate(c.startDate)} to ${formatDate(addDays(today, -1))})` : "";
  const range = `${formatDate(p.startDate)} → ${formatDate(p.endDate)} (${plan.durationDays} days)`;
  const toPay: [string, string] = ["To pay", `${figure(plan.priceMinor)} − ${figure(p.creditMinor)} = ${figure(plan.priceMinor - p.creditMinor)}, before any discount and tax`];
  const newPlan: [string, string] = [`New ${plan.name}`, range];
  if (way === "UNUSED_DAYS") {
    const steps: [string, string][] =
      c.basis === "classes" && c.classCredits
        ? [
            [`Paid for ${c.planName}`, `${figure(c.paidMinor)} for ${c.classCredits} classes`],
            ["Classes not used", `${c.classesLeft ?? 0} of ${c.classCredits}`],
            ["Credit", `${figure(c.paidMinor)} × ${c.classesLeft ?? 0} ÷ ${c.classCredits} = ${figure(p.creditMinor)}`],
          ]
        : [
            [`Paid for ${c.planName}`, `${figure(c.paidMinor)} for ${c.paidDays} days${noFreezes ? `, ${formatDate(c.startDate)} to ${formatDate(c.endDate)}` : " (freeze days not counted)"}`],
            ["Cost per day", `${figure(c.paidMinor)} ÷ ${c.paidDays} ≈ ${figure(Math.round(c.paidMinor / Math.max(c.paidDays, 1)))}`],
            ["Days not used", `${c.daysLeft} days, ${formatDate(today)} to ${formatDate(c.endDate)} (today counts as not used)`],
            ["Credit", `${figure(c.paidMinor)} × ${c.daysLeft} ÷ ${c.paidDays} = ${figure(p.creditMinor)}`],
          ];
    const days = used + plan.durationDays;
    return {
      steps: [...steps, toPay, newPlan],
      note: `The member gets ${days} days in all (${used} on ${c.planName}, ${plan.durationDays} on ${plan.name}) for ${figure(c.paidMinor + plan.priceMinor - p.creditMinor)} before tax. The days used are charged at the ${c.planName} rate.`,
    };
  }
  if (way === "FROM_START") {
    const steps: [string, string][] = [
      [`${c.planName} is swapped from`, `${formatDate(c.startDate)}, its first day`],
      ["Credit", `All ${figure(p.creditMinor)} paid for ${c.planName}`],
      toPay,
      newPlan,
    ];
    if (used > 0) steps.push(["Days already used", `${used} days${usedRange} count inside the ${plan.durationDays}`]);
    if (plan.classCredits !== null && p.classCredits !== null && p.classCredits < plan.classCredits) steps.push(["Classes", `Starts with ${p.classCredits} of ${plan.classCredits}: classes already used come off`]);
    return {
      steps,
      note: `The member gets ${plan.durationDays} days for ${figure(c.paidMinor + plan.priceMinor - p.creditMinor)} before tax, the same as buying ${plan.name} on ${formatDate(c.startDate)}.${used > 0 ? ` It ends ${used} days earlier than starting today.` : ""}`,
    };
  }
  const steps: [string, string][] = [["Credit", `All ${figure(p.creditMinor)} paid for ${c.planName}`], toPay, newPlan];
  if (used > 0) steps.push(["Days already used", `${used} days on ${c.planName}${usedRange}, not charged`]);
  const given = p.creditMinor - c.creditMinor;
  return {
    steps,
    note: `The member gets ${used + plan.durationDays} days for ${figure(c.paidMinor + plan.priceMinor - p.creditMinor)} before tax.${given > 0 ? ` The gym gives the used days free: ${figure(given)} more credit than “Credit unused days”.` : ""}`,
  };
}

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
  ways,
  defaultWay,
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
  ways: Way[];
  defaultWay: UpgradeCreditWay;
  today: string;
  currency: string;
  taxRateBps: number;
  canExceedDiscount: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const form = useForm<UpgradeMembershipFormValues, unknown, UpgradeMembershipInput>({
    resolver: zodResolver(upgradeMembershipSchema),
    defaultValues: { membershipId: current.id, planId: plans[0]?.id ?? "", credit: defaultWay, payNow: "full", amount: "", method: "CASH", reference: "", discount: "", discountReason: "" },
  });
  const [discountText, setDiscountText] = useState("");
  const [planId, payNow, method, amount, way] = useWatch({ control: form.control, name: ["planId", "payNow", "method", "amount", "credit"] });
  const [sum, setSum] = useState<{ open: boolean; way: UpgradeCreditWay | null }>({ open: false, way: null });
  const plan = plans.find((p) => p.id === planId);
  const chosen = way ?? defaultWay;
  const preview = plan?.ways[chosen];
  const creditMinor = preview?.creditMinor ?? 0;
  const sumWay = sum.way ?? chosen;
  const sumPreview = plan?.ways[sumWay];
  const sumLabel = ways.find((x) => x.way === sumWay)?.label ?? "";
  const toPayFor = (p: Preview | undefined) => {
    if (!plan || !p) return 0;
    const t = Math.max(plan.priceMinor - p.creditMinor - (discountMinorFromInput("amount", discountText, plan.priceMinor) ?? 0), 0);
    return t + calculateTax(t, taxRateBps);
  };
  const figure = (v: number) => formatMoneyFigure(v, currency);
  const money = (v: number) => formatMoney(v, currency);

  const discountMinor = plan ? discountMinorFromInput("amount", discountText, plan.priceMinor) : 0;
  const discount = discountMinor ?? 0;
  const problem = plan && discountMinor !== null ? discountProblem({ priceMinor: plan.priceMinor, discountMinor, maxDiscountPct: plan.maxDiscountPct, canExceed: canExceedDiscount }) : null;
  const limitMinor = plan ? discountLimitMinor(plan.priceMinor, plan.maxDiscountPct) : 0;
  const leftAfterCredit = plan ? plan.priceMinor - creditMinor : 0;
  const tooMuch = discount > leftAfterCredit;
  const wayBlocked = !preview || preview.problem !== null;
  const blocked = discountMinor === null || problem !== null || tooMuch;
  const taxable = plan ? Math.max(leftAfterCredit - discount, 0) : 0;
  const tax = calculateTax(taxable, taxRateBps);
  const total = taxable + tax;
  const partMinor = payNow === "partial" ? parseMajorToMinor(amount ?? "") : null;

  const submit = form.handleSubmit(() =>
    startTransition(async () => {
      if (blocked || wayBlocked) return;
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
              <p className="font-semibold">
                {current.basis === "classes" ? `${current.classesLeft ?? 0} of ${current.classCredits} classes left` : `${Math.max(current.paidDays - current.daysLeft, 0)} days used`}
              </p>
              <p className="text-xs text-muted-foreground">{current.basis === "classes" ? "" : `${current.daysLeft} days not used, today included`}</p>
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
          {plan && preview && !preview.problem && (
            <p className="flex items-center gap-2 text-sm">
              <span className="font-medium">New {plan.name}</span>
              <span className="text-muted-foreground">{formatDate(preview.startDate)}</span>
              <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
              <span className="text-muted-foreground">{formatDate(preview.endDate)}</span>
            </p>
          )}
        </Section>

        {plan && (
          <Section title={`How the ${current.planName} money counts`} description="Press ⓘ on a way to see the sum.">
            <fieldset className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <legend className="sr-only">How the {current.planName} money counts</legend>
              {ways.map((x) => {
                const p = plan.ways[x.way];
                const open = sum.open && sumWay === x.way;
                return (
                  <div key={x.way} className="relative">
                    <label
                      className={cn(
                        "grid h-full min-w-0 content-start gap-1 rounded-[16px] border p-4 pr-12 transition-[border-color,box-shadow] has-[:checked]:border-primary has-[:checked]:shadow-[0_0_0_1px_var(--primary)] has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
                        p?.problem ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:border-foreground/25"
                      )}
                    >
                      <input type="radio" value={x.way} disabled={!p || !!p.problem} className="peer sr-only" {...form.register("credit", { onChange: () => setSum((s) => ({ ...s, way: null })) })} />
                      <span className="flex items-center gap-2.5 font-semibold">
                        <span aria-hidden className="grid size-4 shrink-0 place-content-center rounded-full border-2 border-foreground">
                          <span className={cn("size-1.5 rounded-full bg-foreground", chosen === x.way ? "opacity-100" : "opacity-0")} />
                        </span>
                        {x.label}
                      </span>
                      <span className="text-[13px] text-muted-foreground">{WAY_LINES[x.way](current, figure(p?.creditMinor ?? current.paidMinor))}</span>
                      {p && !p.problem ? (
                        <>
                          <span className="type-fig mt-2 text-[1.5rem]">{figure(toPayFor(p))}</span>
                          <span className="text-xs text-muted-foreground">to pay now</span>
                          <span className="mt-1 text-xs">
                            {formatDate(p.startDate)} → {formatDate(p.endDate)}
                          </span>
                        </>
                      ) : (
                        <span className="mt-2 text-[13px] text-bad-text">{p?.problem}</span>
                      )}
                      {x.managersOnly && <span className="mt-2 w-fit rounded-full bg-warn/15 px-2.5 py-0.5 text-[11px] font-semibold text-warn-text">Owners and managers only</span>}
                    </label>
                    <button
                      type="button"
                      onClick={() => setSum({ open: !open, way: x.way })}
                      aria-expanded={open}
                      aria-controls="upgrade-sum"
                      aria-label={`How “${x.label}” is worked out`}
                      className={cn(
                        "absolute top-2 right-2 grid size-10 place-content-center rounded-full font-serif text-sm font-bold italic focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                      )}
                    >
                      <span className={cn("grid size-7 place-content-center rounded-full border-[1.5px] border-foreground", open ? "bg-foreground text-background" : "bg-card")}>i</span>
                    </button>
                  </div>
                );
              })}
            </fieldset>

            {sumPreview && !sumPreview.problem && (
              <div className="rounded-[16px] border bg-muted/40">
                <button
                  type="button"
                  onClick={() => setSum((s) => ({ ...s, open: !s.open }))}
                  aria-expanded={sum.open}
                  aria-controls="upgrade-sum"
                  className="flex min-h-14 w-full items-center justify-between gap-3 rounded-[16px] px-4 py-3 text-left focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <span>
                    <span className="block text-sm font-semibold">How “{sumLabel}” is worked out</span>
                    <span className="block text-xs text-muted-foreground">{sum.open ? "Hide the sum" : "Show the sum, step by step"}</span>
                  </span>
                  <ChevronDown className={cn("size-5 shrink-0 transition-transform motion-reduce:transition-none", sum.open && "rotate-180")} aria-hidden />
                </button>
                {sum.open && (
                  <div id="upgrade-sum" className="px-4 pb-4">
                    {(() => {
                      const s = sumSteps(sumWay, current, plan, sumPreview, figure, today);
                      return (
                        <>
                          <ol className="text-[13px]">
                            {s.steps.map(([label, value], i) => (
                              <li key={label} className="flex flex-wrap gap-x-3.5 gap-y-1 border-t py-2.5">
                                <span aria-hidden className="grid size-6 shrink-0 place-content-center rounded-full bg-muted text-[11px] font-semibold">
                                  {i + 1}
                                </span>
                                <span className="w-44 text-muted-foreground">{label}</span>
                                <span className="min-w-56 flex-1 font-medium">{value}</span>
                              </li>
                            ))}
                          </ol>
                          <p className="mt-2 rounded-[12px] bg-card px-3.5 py-3 text-[13px]">{s.note}</p>
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>
            )}

            {ways.length > 1 && (
              <details className="group rounded-[16px] border">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-[16px] px-4 py-3 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                  <span>
                    <span className="block text-sm font-semibold">{ways.length === 2 ? "Both ways" : `All ${ways.length} ways`} side by side</span>
                    <span className="block text-xs text-muted-foreground">For {plan.name}. Open to compare.</span>
                  </span>
                  <ChevronDown className="size-5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
                </summary>
                <div className="overflow-x-auto px-4 pb-4">
                  <table className="w-full min-w-[560px] text-left text-[13px]">
                    <thead className="text-muted-foreground">
                      <tr>
                        <th scope="col" className="py-2 pr-3 font-medium">Way</th>
                        <th scope="col" className="py-2 pr-3 font-medium">Pay now</th>
                        <th scope="col" className="py-2 pr-3 font-medium">New plan runs</th>
                        <th scope="col" className="py-2 pr-3 font-medium">Days in all</th>
                        <th scope="col" className="py-2 font-medium">Paid in all, before tax</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ways.map((x) => {
                        const p = plan.ways[x.way];
                        const used = Math.max(current.paidDays - current.daysLeft, 0);
                        return (
                          <tr key={x.way} className="border-t">
                            <th scope="row" className="py-2.5 pr-3 font-semibold">{x.label}</th>
                            {p && !p.problem ? (
                              <>
                                <td className="py-2.5 pr-3 tabular-nums">{figure(toPayFor(p))}</td>
                                <td className="py-2.5 pr-3">{formatDate(p.startDate)} → {formatDate(p.endDate)}</td>
                                <td className="py-2.5 pr-3 tabular-nums">{x.way === "FROM_START" ? plan.durationDays : used + plan.durationDays} days</td>
                                <td className="py-2.5 tabular-nums">{figure(current.paidMinor + plan.priceMinor - p.creditMinor)}</td>
                              </>
                            ) : (
                              <td colSpan={4} className="py-2.5 text-muted-foreground">{p?.problem}</td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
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
              <dt className="text-muted-foreground">{chosen === "UNUSED_DAYS" ? `Credit for ${current.planName}` : `${current.planName} paid`}</dt>
              <dd className="tabular-nums font-medium text-good-text">−{money(creditMinor)}</dd>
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
            {wayBlocked ? (preview?.problem ?? "Pick how the money counts.") : blocked ? "Can't upgrade with this discount." : paying}
          </p>
          <Button type="submit" size="lg" className="w-full" disabled={pending || !plan || blocked || wayBlocked}>
            {pending && <Loader2 className="animate-spin" aria-hidden />} {total > 0 ? `Upgrade and take ${figure(payNow === "partial" && partMinor ? partMinor : total)}` : "Upgrade"}
          </Button>
        </div>
      </aside>
    </form>
  );
}
