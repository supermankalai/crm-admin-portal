import { useState } from "react";
import { ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useLocalSearchParams, useRouter } from "expo-router";
import { calculateTax } from "@fitcrm/shared/domain/money";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@fitcrm/shared/validation/payments";
import { BandTail, BandText } from "@/components/band-header";
import { FormCard } from "@/components/blocks";
import { ExtraTimeFields } from "@/components/extra-time";
import { Banner, Button, ChipGroup, EmptyState, FormError, Skeleton, TextField } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { errorMessage, fieldErrorsOf } from "@/lib/errors";
import { extraSummary, NO_EXTRA, type ExtraValue } from "@/lib/extra-time";
import { date, wholeMoney } from "@/lib/format";
import { useExtend, useExtendOptions, type ExtendOptions } from "@/lib/staff-queries";

type PaymentMethod = (typeof PAYMENT_METHODS)[number];
const METHODS = PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }));
const PAY_NOW = [
  { value: "full", label: "Paid in full" },
  { value: "partial", label: "Part payment" },
  { value: "none", label: "Pay later" },
] as const;

/** Add extra time to a membership the member has: one of the plan's offers, or custom. */
export default function ExtendMembership() {
  const { membershipId } = useLocalSearchParams<{ membershipId: string; memberId: string }>();
  const q = useExtendOptions(membershipId);
  if (q.isPending) {
    return (
      <View className="flex-1 bg-page">
        <BandTail />
        <View className="gap-3 p-4">
          <Skeleton className="h-40 w-full rounded-[18px]" />
          <Skeleton className="h-40 w-full rounded-[18px]" />
        </View>
      </View>
    );
  }
  if (!q.data) return <EmptyState icon="calendar-outline" title="Couldn't load the extension" description={errorMessage(q.error)} />;
  return <ExtendForm o={q.data} />;
}

function ExtendForm({ o }: { o: ExtendOptions }) {
  const router = useRouter();
  const online = useOnline();
  const extend = useExtend();
  const fmt = (minor: number) => wholeMoney(minor, o.currency);
  const [extra, setExtra] = useState<ExtraValue>(o.offers[0] ? { ...NO_EXTRA, offer: o.offers[0].id } : { ...NO_EXTRA, offer: "custom" });
  const [payNow, setPayNow] = useState<"full" | "partial" | "none">("full");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [reference, setReference] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const m = o.membership;
  const header = (
    <BandTail>
      <BandText faint className="text-sm">
        For {o.member.name}
      </BandText>
      <BandText className="text-2xl font-extrabold">Extend {m.planName}</BandText>
      <BandText faint className="text-sm">
        {date(m.startDate)} – {date(m.endDate)}
        {m.bonusDays > 0 ? ` · ${m.bonusDays} extra days already` : ""}
      </BandText>
    </BandTail>
  );

  if (o.blocked) {
    return (
      <ScrollView className="flex-1 bg-page" contentContainerClassName="gap-4 pb-10">
        {header}
        <Banner tone="warning" icon="alert-circle-outline">
          {o.blocked}
        </Banner>
        <View className="px-4">
          <Button label="Close" variant="secondary" onPress={() => router.back()} />
        </View>
      </ScrollView>
    );
  }

  const plan = { name: m.planName, ...o.plan };
  const info = extraSummary(extra, o.offers, plan, m.endDate, o.canGoBelowMinimum, fmt);
  const tax = calculateTax(info.priceMinor, o.taxRateBps);
  const total = info.priceMinor + tax;

  const submit = async () => {
    setError(null);
    setErrors({});
    if (info.problem) return;
    try {
      const r = await extend.mutateAsync({ membershipId: m.id, ...extra, payNow: total === 0 ? "none" : payNow, amount, method, reference });
      setDone(`${r.days} more days. ${m.planName} now ends ${date(r.endDate)}.${r.totalMinor > 0 ? ` ${fmt(r.paidMinor)} of ${fmt(r.totalMinor)} paid.` : " Free."}`);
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
          <Text className="text-base text-ink">Extended. {done}</Text>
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
        <FormCard title="Extra time">
          <Text className="text-[13px] text-muted">Starts after the last day. A renewal booked after it moves later by the same days.</Text>
          <ExtraTimeFields offers={o.offers} plan={plan} value={extra} onChange={setExtra} summary={info} canGoBelow={o.canGoBelowMinimum} money={fmt} allowNone={false} />
          {errors.offer || errors.extraPrice || errors.extraReason ? <FormError message={errors.offer || errors.extraPrice || errors.extraReason} /> : null}
        </FormCard>
        {!info.problem && info.newEnd ? (
          <View accessible className="gap-1.5 rounded-[18px] bg-good-soft p-4">
            <Text className="text-sm font-medium text-ink">
              New last day {date(info.newEnd)} (was {date(m.endDate)})
            </Text>
            {total > 0 ? (
              <>
                <Text className="text-sm text-ink">
                  {fmt(info.priceMinor)} + tax {fmt(tax)}
                </Text>
                <Text className="text-[30px] font-bold leading-9 text-ink">{fmt(total)}</Text>
              </>
            ) : (
              <Text className="text-[30px] font-bold leading-9 text-ink">Free</Text>
            )}
          </View>
        ) : null}
        {total > 0 ? (
          <FormCard title="Payment">
            <ChipGroup a11yLabel="Payment" options={PAY_NOW} value={payNow} onChange={setPayNow} />
            {payNow === "partial" ? <TextField label={`Amount received (${o.currency})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" error={errors.amount} /> : null}
            {payNow !== "none" ? (
              <>
                <ChipGroup label="Method" options={METHODS} value={method} onChange={setMethod} />
                <TextField
                  label={method === "TRANSFER" ? "Transfer / UPI reference" : "Reference (optional)"}
                  value={reference}
                  onChangeText={setReference}
                  autoCapitalize="characters"
                  error={errors.reference}
                />
              </>
            ) : null}
          </FormCard>
        ) : null}
        <FormError message={error} />
        {!online ? <FormError message="You're offline. Extending needs a connection." /> : null}
        <Button
          label={total > 0 ? `Extend for ${fmt(total)}` : "Extend for free"}
          icon="calendar-outline"
          onPress={submit}
          loading={extend.isPending}
          disabled={!online || !!info.problem}
        />
      </View>
    </ScrollView>
  );
}
