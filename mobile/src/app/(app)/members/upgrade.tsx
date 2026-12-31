import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/text";
import { useLocalSearchParams, useRouter } from "expo-router";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@fitcrm/shared/validation/payments";
import { BandTail, BandText } from "@/components/band-header";
import { ChoiceCards, FormCard } from "@/components/blocks";
import { Banner, Button, ChipGroup, EmptyState, FormError, Skeleton, TextField } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useOnline } from "@/hooks/use-online";
import { errorMessage, fieldErrorsOf } from "@/lib/errors";
import { date, wholeMoney } from "@/lib/format";
import { discountCheck, upgradeBill, upgradeSteps } from "@/lib/plan-change";
import { useTheme } from "@/lib/theme";
import { useUpgrade, useUpgradeOptions, type UpgradeOptions } from "@/lib/staff-queries";

type PaymentMethod = (typeof PAYMENT_METHODS)[number];
type Way = UpgradeOptions["ways"][number]["way"];
const METHODS = PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }));
const PAY_NOW = [
  { value: "full", label: "Paid in full" },
  { value: "partial", label: "Part payment" },
] as const;

/** Upgrade the current membership to a bigger plan: pick the plan and how the money already paid counts. */
export default function UpgradeMembership() {
  const { membershipId } = useLocalSearchParams<{ membershipId: string; memberId: string }>();
  const q = useUpgradeOptions(membershipId);
  if (q.isPending) {
    return (
      <View className="flex-1 bg-page">
        <BandTail />
        <View className="gap-3 p-4">
          <Skeleton className="h-40 w-full rounded-[18px]" />
          <Skeleton className="h-56 w-full rounded-[18px]" />
        </View>
      </View>
    );
  }
  if (!q.data) return <EmptyState icon="trending-up-outline" title="Couldn't load the upgrade" description={errorMessage(q.error)} />;
  return <UpgradeForm o={q.data} />;
}

function UpgradeForm({ o }: { o: UpgradeOptions }) {
  const router = useRouter();
  const online = useOnline();
  const upgrade = useUpgrade();
  const fmt = (minor: number) => wholeMoney(minor, o.currency);
  const [planId, setPlanId] = useState(o.plans[0]?.id ?? "");
  const [way, setWay] = useState<Way>(o.defaultWay);
  const [info, setInfo] = useState<Way | null>(null);
  const [discount, setDiscount] = useState("");
  const [reason, setReason] = useState("");
  const [payNow, setPayNow] = useState<"full" | "partial">("full");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [reference, setReference] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const c = o.current;
  const header = (
    <BandTail>
      <BandText faint className="text-sm">
        For {o.member.name}
      </BandText>
      <BandText className="text-2xl font-extrabold">Upgrade {c.planName}</BandText>
      <BandText faint className="text-sm">
        {date(c.startDate)} – {date(c.endDate)} · {c.daysLeft === 1 ? "1 day" : `${c.daysLeft} days`} left · {fmt(c.paidMinor)} paid
      </BandText>
    </BandTail>
  );

  if (o.blocked || o.plans.length === 0) {
    return (
      <ScrollView className="flex-1 bg-page" contentContainerClassName="gap-4 pb-10">
        {header}
        <Banner tone="warning" icon="alert-circle-outline">
          {o.blocked ?? "There's no bigger plan to upgrade to."}
        </Banner>
        <View className="px-4">
          <Button label="Close" variant="secondary" onPress={() => router.back()} />
        </View>
      </ScrollView>
    );
  }

  const plan = o.plans.find((p) => p.id === planId) ?? o.plans[0];
  const preview = plan.ways.find((w) => w.way === way) ?? plan.ways[0];
  const disc = discountCheck({ plan, canExceed: o.canExceedDiscount, text: discount, money: fmt });
  const bill = upgradeBill({ priceMinor: plan.priceMinor, creditMinor: preview.creditMinor, discountMinor: disc.discountMinor ?? 0, taxRateBps: o.taxRateBps });
  const discountError = disc.blocked && discount.trim() !== "" ? disc.note : bill.tooMuchDiscount ? `The discount can't be more than what's left to pay (${fmt(bill.leftMinor)}).` : errors.discount;
  const blocked = !!preview.problem || disc.blocked || bill.tooMuchDiscount;

  const submit = async () => {
    setError(null);
    setErrors({});
    try {
      const r = await upgrade.mutateAsync({ membershipId: c.id, planId: plan.id, credit: preview.way, discount, discountReason: reason, payNow, amount, method, reference });
      setDone(`${plan.name} from ${date(r.startDate)} to ${date(r.endDate)}. Invoice ${r.invoiceNumber}: ${fmt(r.paidMinor)} of ${fmt(r.totalMinor)} paid, after ${fmt(r.creditMinor)} credit.`);
    } catch (e) {
      setErrors(fieldErrorsOf(e));
      setError(errorMessage(e));
    }
  };

  if (done) {
    return (
      <ScrollView className="flex-1 bg-page" contentContainerClassName="gap-4 pb-10">
        <BandTail />
        <View accessibilityRole="alert" className="mx-4 rounded-[18px] bg-good-soft p-4">
          <Text className="text-base text-ink">Upgraded. {done}</Text>
        </View>
        <View className="px-4">
          <Button label="Back to member" onPress={() => router.back()} />
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="pb-10" keyboardShouldPersistTaps="handled">
      {header}
      <View className="gap-3.5 p-4">
        <FormCard title="New plan">
          <ChoiceCards label="New plan" options={o.plans.map((p) => ({ value: p.id, title: p.name, sub: `${p.durationDays} days`, right: fmt(p.priceMinor) }))} value={plan.id} onChange={setPlanId} />
        </FormCard>

        <FormCard title="How the money paid counts">
          <View accessibilityRole="radiogroup" accessibilityLabel="How the money paid counts" className="gap-2">
            {o.ways.map((w) => {
              const p = plan.ways.find((x) => x.way === w.way);
              if (!p) return null;
              const pay = upgradeBill({ priceMinor: plan.priceMinor, creditMinor: p.creditMinor, discountMinor: 0, taxRateBps: 0 }).leftMinor;
              const sum = upgradeSteps(w.way, c, plan, p, fmt, date);
              return (
                <WayCard
                  key={w.way}
                  title={w.label}
                  line={p.problem ?? `${fmt(pay)} before tax · ${date(p.startDate)} – ${date(p.endDate)}`}
                  badge={w.managersOnly ? "Owners and managers" : undefined}
                  selected={w.way === preview.way}
                  disabled={!!p.problem}
                  open={info === w.way}
                  steps={sum.steps}
                  note={sum.note}
                  onSelect={() => setWay(w.way)}
                  onInfo={() => setInfo((v) => (v === w.way ? null : w.way))}
                />
              );
            })}
          </View>
        </FormCard>

        <FormCard title="Discount">
          <TextField label={`Discount (${o.currency}, optional)`} value={discount} onChangeText={setDiscount} keyboardType="decimal-pad" hint={discountError ? undefined : disc.note} error={discountError} />
          {disc.overLimit && !disc.blocked ? (
            <Banner inline tone="warning" icon="alert-circle-outline">
              {disc.note}
            </Banner>
          ) : null}
          {(disc.discountMinor ?? 0) > 0 ? <TextField label="Reason (optional)" value={reason} onChangeText={setReason} maxLength={120} error={errors.discountReason} /> : null}
        </FormCard>

        <View accessible className="gap-1.5 rounded-[18px] bg-good-soft p-4">
          <Text className="text-sm text-ink">
            {fmt(plan.priceMinor)} − {fmt(preview.creditMinor)} credit{(disc.discountMinor ?? 0) > 0 ? ` − ${fmt(disc.discountMinor ?? 0)} discount` : ""} + tax {fmt(bill.taxMinor)}
          </Text>
          <Text className="text-[30px] font-bold leading-9 text-ink">{fmt(bill.totalMinor)}</Text>
          <Text className="text-sm text-muted">
            {plan.name}: {date(preview.startDate)} – {date(preview.endDate)}
          </Text>
        </View>

        <FormCard title="Payment">
          <ChipGroup a11yLabel="Payment" options={PAY_NOW} value={payNow} onChange={setPayNow} />
          {payNow === "partial" ? <TextField label={`Amount received (${o.currency})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" error={errors.amount} /> : null}
          <ChipGroup label="Method" options={METHODS} value={method} onChange={setMethod} />
          <TextField label={method === "TRANSFER" ? "Transfer / UPI reference" : "Reference (optional)"} value={reference} onChangeText={setReference} autoCapitalize="characters" error={errors.reference} />
        </FormCard>

        <FormError message={error} />
        {!online ? <FormError message="You're offline. Upgrading needs a connection." /> : null}
        <Button label={payNow === "full" ? `Upgrade and take ${fmt(bill.totalMinor)}` : "Upgrade with part payment"} icon="trending-up-outline" onPress={submit} loading={upgrade.isPending} disabled={!online || blocked} />
      </View>
    </ScrollView>
  );
}

function WayCard(a: { title: string; line: string; badge?: string; selected: boolean; disabled: boolean; open: boolean; steps: [string, string][]; note: string; onSelect: () => void; onInfo: () => void }) {
  const { fill, onFill } = useBrand();
  const t = useTheme();
  return (
    <View className="rounded-2xl bg-card" style={{ borderWidth: a.selected ? 2 : 1, borderColor: a.selected ? fill : t.line, opacity: a.disabled ? 0.6 : 1 }}>
      <View className="flex-row items-center">
        <Pressable
          accessibilityRole="radio"
          accessibilityLabel={`${a.title}, ${a.line}`}
          accessibilityState={{ selected: a.selected, checked: a.selected, disabled: a.disabled }}
          disabled={a.disabled}
          onPress={a.onSelect}
          className="min-h-14 flex-1 flex-row items-center gap-3 py-2.5 pl-3.5"
        >
          <View style={a.selected ? { width: 20, height: 20, borderRadius: 10, backgroundColor: fill } : { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: t.muted }} className="items-center justify-center">
            {a.selected ? <Ionicons name="checkmark" size={14} color={onFill} /> : null}
          </View>
          <View className="min-w-0 flex-1">
            <Text className="text-[15px] font-bold text-ink">{a.title}</Text>
            <Text className="text-[13px] text-muted">{a.line}</Text>
            {a.badge ? <Text className="text-[12px] font-semibold text-muted">{a.badge}</Text> : null}
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`How ${a.title} is worked out`} accessibilityState={{ expanded: a.open }} onPress={a.onInfo} hitSlop={6} className="h-12 w-12 items-center justify-center">
          <Ionicons name={a.open ? "information-circle" : "information-circle-outline"} size={22} color={a.open ? fill : t.muted} />
        </Pressable>
      </View>
      {a.open ? (
        <View className="gap-2 border-t border-line px-3.5 pb-3.5 pt-3">
          {a.steps.map(([label, value]) => (
            <View key={label} className="gap-0.5">
              <Text className="text-[12px] font-semibold text-muted">{label}</Text>
              <Text className="text-sm tabular-nums text-ink">{value}</Text>
            </View>
          ))}
          <Text className="text-sm text-ink">{a.note}</Text>
        </View>
      ) : null}
    </View>
  );
}
