import { useState } from "react";
import { ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { priceMembershipSale, renewalStartDate } from "@fitcrm/shared/domain/billing";
import { addDays, isDateString } from "@fitcrm/shared/domain/dates";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, sellMembershipSchema } from "@fitcrm/shared/validation/payments";
import { BandTail, BandText } from "@/components/band-header";
import { ChoiceCards, FormCard } from "@/components/blocks";
import { Banner, Button, ChipGroup, EmptyState, FormError, Skeleton, TextField } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage, fieldErrorsOf } from "@/lib/errors";
import { date, localDay, money, wholeMoney } from "@/lib/format";
import { discountCheck } from "@/lib/plan-change";
import { ExtraTimeFields } from "@/components/extra-time";
import { extraSummary, NO_EXTRA, type ExtraValue } from "@/lib/extra-time";
import { useSellMembership, useStaffMember, useStaffPlans, type StaffMemberProfile } from "@/lib/staff-queries";

type Values = z.input<typeof sellMembershipSchema>;
const METHODS = PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }));
const PAY_NOW = [
  { value: "full", label: "Paid in full" },
  { value: "partial", label: "Part payment" },
  { value: "none", label: "Pay later" },
] as const;

/** Sell or renew: pick a plan, see the price with tax, and take payment now or later. */
export default function SellMembership() {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  const plans = useStaffPlans(memberId);
  const member = useStaffMember(memberId);
  const { gym } = useSession();
  const [today] = useState(() => localDay(new Date().toISOString(), gym?.timezone ?? "UTC"));
  // Render the form once the member is known, so the start date defaults to the day after their
  // current membership ends (a renewal never overlaps).
  if (plans.isPending || member.isPending) {
    return (
      <View className="flex-1 bg-page">
        <BandTail />
        <View className="gap-3 p-4">
          <Skeleton className="h-56 w-full rounded-[18px]" />
          <Skeleton className="h-24 w-full rounded-[18px]" />
        </View>
      </View>
    );
  }
  if (!plans.data || !member.data) return <EmptyState icon="card-outline" title="Couldn't load plans" description={errorMessage(plans.error ?? member.error)} />;
  if (plans.data.plans.length === 0) return <EmptyState icon="card-outline" title="No plans to sell" description="Create a membership plan in the web portal first." />;
  return <SellForm memberId={memberId} profile={member.data} plans={plans.data} today={today} />;
}

function SellForm({ memberId, profile, plans, today }: { memberId: string; profile: StaffMemberProfile; plans: NonNullable<ReturnType<typeof useStaffPlans>["data"]>; today: string }) {
  const router = useRouter();
  const online = useOnline();
  const sell = useSellMembership();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [extra, setExtra] = useState<ExtraValue>(NO_EXTRA);
  const latestEnd = profile.memberships.filter((m) => m.state === "active" || m.state === "frozen" || m.state === "upcoming").reduce<string | null>((acc, m) => (!acc || m.endDate > acc ? m.endDate : acc), null);
  const form = useForm<Values, unknown, z.output<typeof sellMembershipSchema>>({
    resolver: zodResolver(sellMembershipSchema),
    defaultValues: { memberId, planId: plans.plans[0].id, startDate: renewalStartDate(today, latestEnd), discount: "", discountReason: "", payNow: "full", amount: "", method: "CASH", reference: "" },
  });
  const [planId, startDate, payNow, method, discount] = useWatch({ control: form.control, name: ["planId", "startDate", "payNow", "method", "discount"] });
  const plan = plans.plans.find((p) => p.id === planId) ?? plans.plans[0];
  // The plan's discount limit, explained before the tap; the server checks it again.
  const disc = discountCheck({ plan, canExceed: plans.canExceedDiscount, text: discount ?? "", money: (m) => wholeMoney(m, plans.currency) });
  const off = disc.blocked ? 0 : (disc.discountMinor ?? 0);
  // The plan's offers this member can get (new member or renewal), plus custom extra time.
  const offers = plans.offers.filter((o) => o.planId === plan.id && (plans.audience ? o.audiences.includes(plans.audience) : true));
  const planEnd = isDateString(startDate) ? addDays(startDate, plan.durationDays - 1) : null;
  const extraInfo = extraSummary(extra, offers, plan, planEnd, plans.canExceedDiscount, (m) => wholeMoney(m, plans.currency));
  const extraBlocked = extra.offer !== "" && extraInfo.problem !== null;
  const base = isDateString(startDate) ? priceMembershipSale({ ...plan, priceMinor: plan.priceMinor - off + extraInfo.priceMinor }, plans.taxRateBps, startDate, today) : null;
  const price = base && extraInfo.newEnd && extra.offer !== "" && !extraBlocked ? { ...base, endDate: extraInfo.newEnd } : base;

  const submit = form.handleSubmit(async () => {
    setError(null);
    try {
      if (extraBlocked) return;
      const r = await sell.mutateAsync({ ...form.getValues(), ...extra });
      setDone(
        `${plan.name} sold, ${date(r.startDate)} – ${date(r.endDate)}${r.bonusDays > 0 ? ` (${r.bonusDays} extra days)` : ""}. Invoice ${r.invoiceNumber}: ${money(r.paidMinor, plans.currency)} of ${money(r.totalMinor, plans.currency)} paid.`
      );
    } catch (e) {
      for (const [k, v] of Object.entries(fieldErrorsOf(e))) form.setError(k as keyof Values, { message: v });
      setError(errorMessage(e));
    }
  });

  if (done) {
    return (
      <ScrollView className="flex-1 bg-page" contentContainerClassName="gap-4 pb-10">
        <BandTail />
        <View accessibilityRole="alert" className="mx-4 flex-row gap-3 rounded-[18px] bg-good-soft p-4">
          <Text className="flex-1 text-base text-ink">{done}</Text>
        </View>
        <View className="px-4">
          <Button label="Back to member" onPress={() => router.dismissTo({ pathname: "/members/[memberId]", params: { memberId } })} />
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="pb-10" keyboardShouldPersistTaps="handled">
      <BandTail>
        <BandText faint className="text-sm">
          For {profile.member.name}
        </BandText>
      </BandTail>
      <View className="gap-3.5 p-4">
        <FormCard title="Plan">
          <Controller
            control={form.control}
            name="planId"
            render={({ field: f }) => (
              <ChoiceCards
                label="Plan"
                options={plans.plans.map((p) => ({ value: p.id, title: p.name, right: wholeMoney(p.priceMinor, plans.currency) }))}
                value={f.value}
                onChange={(v) => {
                  f.onChange(v);
                  // Offers belong to a plan.
                  setExtra((x) => (x.offer === "custom" ? x : NO_EXTRA));
                }}
              />
            )}
          />
          <Controller
            control={form.control}
            name="startDate"
            render={({ field: f, fieldState }) => <TextField label="Start date" value={f.value} onChangeText={f.onChange} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" error={fieldState.error?.message} />}
          />
        </FormCard>
        {offers.length > 0 || plan.allowCustomExtend ? (
          <FormCard title="Extra time">
            <Text className="text-[13px] text-muted">
              {plans.audience === "NEW_MEMBERS" ? "Offers for new members joining." : plans.audience === "RENEWALS" ? "Offers for members renewing." : "Offers on this plan."}
            </Text>
            <ExtraTimeFields
              offers={offers}
              plan={plan}
              value={extra}
              onChange={setExtra}
              summary={extraInfo}
              canGoBelow={plans.canExceedDiscount}
              money={(m) => wholeMoney(m, plans.currency)}
              allowNone
            />
          </FormCard>
        ) : null}
        <FormCard title="Discount">
          <Controller
            control={form.control}
            name="discount"
            render={({ field: f, fieldState }) => (
              <TextField
                label={`Discount (${plans.currency}, optional)`}
                value={f.value}
                onChangeText={f.onChange}
                keyboardType="decimal-pad"
                hint={disc.blocked && (f.value ?? "").trim() !== "" ? undefined : disc.note}
                error={disc.blocked && (f.value ?? "").trim() !== "" ? disc.note : fieldState.error?.message}
              />
            )}
          />
          {disc.overLimit && !disc.blocked ? (
            <Banner inline tone="warning" icon="alert-circle-outline">
              {disc.note}
            </Banner>
          ) : null}
          {off > 0 ? (
            <Controller
              control={form.control}
              name="discountReason"
              render={({ field: f, fieldState }) => <TextField label="Reason (optional)" value={f.value} onChangeText={f.onChange} maxLength={120} error={fieldState.error?.message} />}
            />
          ) : null}
        </FormCard>
        {price ? (
          <View accessible className="gap-1.5 rounded-[18px] bg-good-soft p-4">
            <Text className="text-sm font-medium text-ink">
              {date(price.startDate)} – {date(price.endDate)}
              {price.classCredits !== null ? ` · ${price.classCredits} classes` : ""}
            </Text>
            <Text className="text-sm text-ink">
              {off > 0 ? `${money(plan.priceMinor, plans.currency)} − ${money(off, plans.currency)} discount${extraInfo.priceMinor > 0 && !extraBlocked ? "" : " ="} ` : ""}
              {extraInfo.priceMinor > 0 && !extraBlocked ? `${off > 0 ? "" : money(plan.priceMinor, plans.currency)} + ${money(extraInfo.priceMinor, plans.currency)} extra time = ` : ""}
              {money(price.subtotalMinor, plans.currency)} + tax {money(price.taxMinor, plans.currency)}
            </Text>
            <Text className="text-[30px] font-bold leading-9 text-ink">{money(price.totalMinor, plans.currency)}</Text>
          </View>
        ) : null}
        <FormCard title="Payment">
          <Controller control={form.control} name="payNow" render={({ field: f }) => <ChipGroup a11yLabel="Payment" options={PAY_NOW} value={f.value} onChange={f.onChange} />} />
          {payNow === "partial" ? (
            <Controller
              control={form.control}
              name="amount"
              render={({ field: f, fieldState }) => <TextField label={`Amount received (${plans.currency})`} value={f.value} onChangeText={f.onChange} keyboardType="decimal-pad" error={fieldState.error?.message} />}
            />
          ) : null}
          {payNow !== "none" ? (
            <>
              <Controller control={form.control} name="method" render={({ field: f }) => <ChipGroup label="Method" options={METHODS} value={f.value} onChange={f.onChange} />} />
              <Controller
                control={form.control}
                name="reference"
                render={({ field: f, fieldState }) => (
                  <TextField label={method === "TRANSFER" ? "Transfer / UPI reference" : "Reference (optional)"} value={f.value} onChangeText={f.onChange} autoCapitalize="characters" error={fieldState.error?.message} />
                )}
              />
            </>
          ) : null}
        </FormCard>
        <FormError message={error} />
        {!online ? <FormError message="You're offline. Selling needs a connection." /> : null}
        <Button label={price ? `Sell for ${money(price.totalMinor, plans.currency)}` : "Sell membership"} icon="card-outline" onPress={submit} loading={sell.isPending} disabled={!online || disc.blocked || extraBlocked} />
      </View>
    </ScrollView>
  );
}
