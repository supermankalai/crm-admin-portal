"use client";

import { Check, Gift, OctagonAlert, SlidersHorizontal } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { formatDate, type DateString } from "@/domain/dates";
import { formatMoneyFigure, minorToMajorInput, parseMajorToMinor } from "@/domain/money";
import { customExtraProblem, customMinimumMinor, EXTRA_MAX, NO_MINIMUM_TEXT, EXTRA_UNITS, extendEndDate, extraDays, extraLabel, extraTimeLabel, planRateMinor, type ExtraUnit } from "@/domain/offers";
import { cn } from "@/lib/utils";

export type PickerOffer = { id: string; name: string; extraCount: number; extraUnit: ExtraUnit; extraPriceMinor: number; endsOn: string | null };
export type PickerPlan = { name: string; priceMinor: number; durationDays: number; allowCustomExtend: boolean; extendMinMonthMinor: number };
export type ExtraValue = { offer: string; extraCount: string; extraUnit: ExtraUnit; extraPrice: string; extraReason: string };

export const NO_EXTRA: ExtraValue = { offer: "", extraCount: "1", extraUnit: "MONTHS", extraPrice: "0", extraReason: "" };

const UNIT_LABELS: Record<ExtraUnit, string> = { DAYS: "Days", WEEKS: "Weeks", MONTHS: "Months" };

export type ExtraSummary = {
  /** Days added (0 when none or not valid yet). */
  days: number;
  priceMinor: number;
  newEnd: DateString | null;
  label: string | null;
  /** The custom price is below the plan's lowest. */
  belowMinimum: boolean;
  minimumMinor: number;
  /** Why it can't go ahead as it is (shown in place of the button). */
  problem: string | null;
};

/** What the chosen extra time adds, worked out the way the server does. */
export function extraSummary(value: ExtraValue, offers: PickerOffer[], plan: PickerPlan | undefined, endDate: DateString | null, canGoBelow: boolean, currency: string): ExtraSummary {
  const none: ExtraSummary = { days: 0, priceMinor: 0, newEnd: endDate, label: null, belowMinimum: false, minimumMinor: 0, problem: null };
  if (!plan || value.offer === "") return none;
  if (value.offer !== "custom") {
    const o = offers.find((x) => x.id === value.offer);
    if (!o) return { ...none, problem: "Pick an offer." };
    return {
      ...none,
      days: endDate ? extraDays(endDate, o.extraCount, o.extraUnit) : 0,
      priceMinor: o.extraPriceMinor,
      newEnd: endDate ? extendEndDate(endDate, o.extraCount, o.extraUnit) : null,
      label: extraLabel(o.extraCount, o.extraUnit, o.name),
    };
  }
  const count = Number(value.extraCount);
  if (!Number.isInteger(count) || count < 1 || count > EXTRA_MAX[value.extraUnit]) return { ...none, problem: `Enter 1 to ${EXTRA_MAX[value.extraUnit]} ${value.extraUnit.toLowerCase()}.` };
  const price = parseMajorToMinor(value.extraPrice === "" ? "0" : value.extraPrice);
  if (price === null) return { ...none, problem: "Enter the price like 500, or 0 for free." };
  const days = endDate ? extraDays(endDate, count, value.extraUnit) : count * (value.extraUnit === "DAYS" ? 1 : value.extraUnit === "WEEKS" ? 7 : 30);
  const minimumMinor = customMinimumMinor(plan.extendMinMonthMinor, days);
  const belowMinimum = price < minimumMinor;
  const code = customExtraProblem({ days, priceMinor: price, minMonthMinor: plan.extendMinMonthMinor, canGoBelow, reason: value.extraReason });
  let problem: string | null = null;
  if (code === "no_minimum") problem = NO_MINIMUM_TEXT;
  else if (code === "below_minimum") problem = `The lowest price for this is ${formatMoneyFigure(minimumMinor, currency)}. Raise it, or ask an owner or manager.`;
  else if (code === "reason_needed") problem = "Give a reason for going below the lowest price.";
  return { days, priceMinor: price, newEnd: endDate ? extendEndDate(endDate, count, value.extraUnit) : null, label: extraLabel(count, value.extraUnit, null), belowMinimum, minimumMinor, problem };
}

const card =
  "group relative grid min-w-0 cursor-pointer content-start gap-1 rounded-[16px] border p-3.5 transition-[border-color,box-shadow] hover:border-foreground/25 has-[:checked]:border-primary has-[:checked]:shadow-[0_0_0_1px_var(--primary)] has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50";

function Tick() {
  return (
    <span aria-hidden className="absolute top-3 right-3 grid size-5 place-content-center rounded-full bg-primary text-primary-foreground opacity-0 transition-opacity group-has-[:checked]:opacity-100">
      <Check className="size-3" strokeWidth={3} />
    </span>
  );
}

/**
 * Offers as cards, plus custom extra time: a number, days/weeks/months, and a price with quick
 * picks (free, the plan's lowest, the plan's own rate).
 */
export function ExtraTimePicker({
  name,
  offers,
  plan,
  value,
  onChange,
  canGoBelow,
  currency,
  allowNone,
  summary,
}: {
  name: string;
  offers: PickerOffer[];
  plan: PickerPlan;
  value: ExtraValue;
  onChange: (v: ExtraValue) => void;
  canGoBelow: boolean;
  currency: string;
  allowNone: boolean;
  summary: ExtraSummary;
}) {
  const figure = (v: number) => formatMoneyFigure(v, currency);
  const set = (patch: Partial<ExtraValue>) => onChange({ ...value, ...patch });
  const custom = value.offer === "custom";
  const rate = planRateMinor(plan, summary.days || 30);
  const quick: [string, number][] = [
    ["Free", 0],
    ...(plan.extendMinMonthMinor > 0 ? ([[`Lowest ${figure(summary.minimumMinor)}`, summary.minimumMinor]] as [string, number][]) : []),
    [`Plan rate ${figure(rate)}`, rate],
  ];

  return (
    <div className="grid gap-4">
      <fieldset className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        <legend className="sr-only">Extra time</legend>
        {allowNone && (
          <label className={card}>
            <input type="radio" name={name} className="sr-only" checked={value.offer === ""} onChange={() => set({ offer: "" })} />
            <span className="pr-6 font-semibold">No extra time</span>
            <span className="text-xs text-muted-foreground">Just the plan</span>
            <Tick />
          </label>
        )}
        {offers.map((o) => (
          <label key={o.id} className={card}>
            <input type="radio" name={name} className="sr-only" checked={value.offer === o.id} onChange={() => set({ offer: o.id })} />
            <span className="flex items-center gap-1.5 pr-6 text-xs text-muted-foreground">
              <Gift className="size-3.5 text-brand" aria-hidden /> {o.name}
            </span>
            <span className="font-semibold">+{extraTimeLabel(o.extraCount, o.extraUnit)}</span>
            <span className={cn("text-xs font-medium", o.extraPriceMinor === 0 ? "text-good-text" : "text-muted-foreground")}>
              {o.extraPriceMinor === 0 ? "Free" : `+ ${figure(o.extraPriceMinor)}`}
              {o.endsOn ? ` · till ${formatDate(o.endsOn)}` : ""}
            </span>
            <Tick />
          </label>
        ))}
        {plan.allowCustomExtend && (
          <label className={card}>
            <input type="radio" name={name} className="sr-only" checked={custom} onChange={() => set({ offer: "custom" })} />
            <span className="flex items-center gap-1.5 pr-6 text-xs text-muted-foreground">
              <SlidersHorizontal className="size-3.5" aria-hidden /> Custom
            </span>
            <span className="font-semibold">Custom extra time</span>
            <span className="text-xs text-muted-foreground">Any days, weeks or months</span>
            <Tick />
          </label>
        )}
      </fieldset>

      {custom && (
        <div className="grid gap-4 rounded-[16px] border bg-muted/40 p-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor={`${name}-count`}>How much</Label>
              <div className="flex gap-2">
                <Input id={`${name}-count`} type="number" min={1} max={EXTRA_MAX[value.extraUnit]} className="w-20" value={value.extraCount} onChange={(e) => set({ extraCount: e.target.value })} />
                <NativeSelect aria-label="Unit" value={value.extraUnit} onChange={(e) => set({ extraUnit: e.target.value as ExtraUnit })} className="w-auto">
                  {EXTRA_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {UNIT_LABELS[u]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`${name}-price`}>Price ({currency}, before tax)</Label>
              <Input id={`${name}-price`} inputMode="decimal" className="w-32" value={value.extraPrice} onChange={(e) => set({ extraPrice: e.target.value })} aria-invalid={!!summary.problem && !summary.belowMinimum} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Quick prices">
            {quick.map(([label, minor]) => (
              <button
                key={label}
                type="button"
                onClick={() => set({ extraPrice: minorToMajorInput(minor) })}
                className={cn(
                  "h-8 rounded-full border px-3 text-[13px] font-semibold transition-colors",
                  parseMajorToMinor(value.extraPrice || "0") === minor ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {plan.extendMinMonthMinor > 0
              ? `${plan.name}'s lowest price is ${figure(plan.extendMinMonthMinor)} a month, worked out per day.${canGoBelow ? " You can go lower with a reason." : ""}`
              : `${plan.name} has no lowest price: extra time can be free.`}
          </p>
          {summary.belowMinimum && canGoBelow && (
            <div className="grid gap-1.5">
              <Label htmlFor={`${name}-reason`}>Reason for going below {figure(summary.minimumMinor)}</Label>
              <Input id={`${name}-reason`} maxLength={200} placeholder="e.g. Gym closed for repairs" value={value.extraReason} onChange={(e) => set({ extraReason: e.target.value })} />
            </div>
          )}
        </div>
      )}

      {summary.problem && value.offer !== "" ? (
        <p className="flex gap-2.5 rounded-[12px] border border-bad/30 bg-bad/5 px-3.5 py-3 text-[13px] text-bad-text" role="alert">
          <OctagonAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {summary.problem}
        </p>
      ) : summary.label && summary.newEnd ? (
        <p className="text-[13px] text-muted-foreground">
          {summary.label}: {summary.days} more days, now ends <strong className="font-semibold text-foreground">{formatDate(summary.newEnd)}</strong>
          {summary.priceMinor > 0 ? `, ${figure(summary.priceMinor)} more` : ", free"}.
        </p>
      ) : null}
    </div>
  );
}
