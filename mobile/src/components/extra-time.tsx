import { View } from "react-native";
import { Text } from "@/components/text";
import { minorToMajorInput, parseMajorToMinor } from "@fitcrm/shared/domain/money";
import { extraTimeLabel, planRateMinor, type ExtraUnit } from "@fitcrm/shared/domain/offers";
import { ChoiceCards } from "@/components/blocks";
import { Banner, ChipGroup, TextField } from "@/components/ui";
import { date } from "@/lib/format";
import type { ExtraOffer, ExtraPlan, ExtraSummary, ExtraValue } from "@/lib/extra-time";

const UNITS = [
  { value: "DAYS", label: "Days" },
  { value: "WEEKS", label: "Weeks" },
  { value: "MONTHS", label: "Months" },
] as const;

/**
 * Offers as cards (plus "No extra time" on a sale) and custom extra time: how much, the unit, and a
 * price with quick picks. The summary line says what it adds.
 */
export function ExtraTimeFields({
  offers,
  plan,
  value,
  onChange,
  summary,
  canGoBelow,
  money,
  allowNone,
}: {
  offers: ExtraOffer[];
  plan: ExtraPlan;
  value: ExtraValue;
  onChange: (v: ExtraValue) => void;
  summary: ExtraSummary;
  canGoBelow: boolean;
  money: (minor: number) => string;
  allowNone: boolean;
}) {
  const set = (patch: Partial<ExtraValue>) => onChange({ ...value, ...patch });
  const options = [
    ...(allowNone ? [{ value: "", title: "No extra time", sub: "Just the plan" }] : []),
    ...offers.map((o) => ({
      value: o.id,
      title: `+${extraTimeLabel(o.extraCount, o.extraUnit)}`,
      sub: `${o.name}${o.endsOn ? ` · till ${date(o.endsOn)}` : ""}`,
      right: o.extraPriceMinor === 0 ? "Free" : `+ ${money(o.extraPriceMinor)}`,
    })),
    ...(plan.allowCustomExtend ? [{ value: "custom", title: "Custom extra time", sub: "Any days, weeks or months" }] : []),
  ];
  const rate = planRateMinor(plan, summary.days || 30);
  const quick = [
    { value: "0", label: "Free" },
    ...(plan.extendMinMonthMinor > 0 ? [{ value: String(summary.minimumMinor), label: `Lowest ${money(summary.minimumMinor)}` }] : []),
    { value: String(rate), label: `Plan rate ${money(rate)}` },
  ];
  const priceMinor = parseMajorToMinor(value.extraPrice.trim() === "" ? "0" : value.extraPrice);

  return (
    <View className="gap-3">
      <ChoiceCards label="Extra time" options={options} value={value.offer} onChange={(offer) => set({ offer })} />
      {value.offer === "custom" ? (
        <View className="gap-3">
          <TextField label="How much" value={value.extraCount} onChangeText={(extraCount) => set({ extraCount })} keyboardType="number-pad" />
          <ChipGroup a11yLabel="Unit" options={UNITS} value={value.extraUnit} onChange={(extraUnit: ExtraUnit) => set({ extraUnit })} />
          <TextField label="Price (before tax)" value={value.extraPrice} onChangeText={(extraPrice) => set({ extraPrice })} keyboardType="decimal-pad" />
          <ChipGroup
            a11yLabel="Quick prices"
            options={quick}
            value={priceMinor === null ? "" : String(priceMinor)}
            onChange={(v: string) => set({ extraPrice: minorToMajorInput(Number(v)) })}
          />
          <Text className="text-[13px] text-muted">
            {plan.extendMinMonthMinor > 0
              ? `${plan.name}'s lowest price is ${money(plan.extendMinMonthMinor)} a month, worked out per day.${canGoBelow ? " You can go lower with a reason." : ""}`
              : `${plan.name} has no lowest price: extra time can be free.`}
          </Text>
          {summary.belowMinimum && canGoBelow ? (
            <TextField label={`Reason for going below ${money(summary.minimumMinor)}`} value={value.extraReason} onChangeText={(extraReason) => set({ extraReason })} maxLength={200} />
          ) : null}
        </View>
      ) : null}
      {summary.problem && value.offer !== "" ? (
        <Banner inline tone="danger" icon="alert-circle-outline">
          {summary.problem}
        </Banner>
      ) : summary.label && summary.newEnd ? (
        <Text className="text-[13px] text-muted">
          {summary.label}: {summary.days} more days, now ends {date(summary.newEnd)}
          {summary.priceMinor > 0 ? `, ${money(summary.priceMinor)} more` : ", free"}.
        </Text>
      ) : null}
    </View>
  );
}
