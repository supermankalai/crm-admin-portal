import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/text";
import { useLocalSearchParams, useRouter } from "expo-router";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@fitcrm/shared/validation/payments";
import { BandTail, BandText } from "@/components/band-header";
import { FormCard } from "@/components/blocks";
import { Banner, Button, ChipGroup, EmptyState, FormError, ListRow, Skeleton, TextField } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useOnline } from "@/hooks/use-online";
import { errorMessage, fieldErrorsOf } from "@/lib/errors";
import { date, wholeMoney } from "@/lib/format";
import { transferFee } from "@/lib/plan-change";
import { useTheme } from "@/lib/theme";
import { useStaffMembers, useTransfer, useTransferOptions, type TransferOptions } from "@/lib/staff-queries";

type PaymentMethod = (typeof PAYMENT_METHODS)[number];
const METHODS = PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }));
const WHO = [
  { value: "member", label: "A member" },
  { value: "new", label: "Someone new" },
] as const;
const PAID_BY = [
  { value: "giver", label: "The giver" },
  { value: "receiver", label: "The receiver" },
] as const;
const PAY_NOW = [
  { value: "full", label: "Paid in full" },
  { value: "partial", label: "Part payment" },
  { value: "none", label: "Pay later" },
] as const;

/** Hand the days left on a membership to someone else, for the plan's transfer fee. Owners and managers only. */
export default function TransferMembership() {
  const { membershipId } = useLocalSearchParams<{ membershipId: string; memberId: string }>();
  const q = useTransferOptions(membershipId);
  if (q.isPending) {
    return (
      <View className="flex-1 bg-page">
        <BandTail />
        <View className="gap-3 p-4">
          <Skeleton className="h-32 w-full rounded-[18px]" />
          <Skeleton className="h-56 w-full rounded-[18px]" />
        </View>
      </View>
    );
  }
  if (!q.data) return <EmptyState icon="swap-horizontal-outline" title="Couldn't load the transfer" description={errorMessage(q.error)} />;
  return <TransferForm o={q.data} />;
}

function TransferForm({ o }: { o: TransferOptions }) {
  const router = useRouter();
  const online = useOnline();
  const transfer = useTransfer();
  const fmt = (minor: number) => wholeMoney(minor, o.currency);
  const [who, setWho] = useState<"member" | "new">("member");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [feePaidBy, setFeePaidBy] = useState<"giver" | "receiver">("giver");
  const [payNow, setPayNow] = useState<"full" | "partial" | "none">("full");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [reference, setReference] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const term = search.trim();
  const found = useStaffMembers({ q: who === "member" && !picked && term.length >= 2 ? term : "" });
  const matches = term.length >= 2 ? (found.data?.pages.flatMap((p) => p.items) ?? []).filter((m) => m.id !== o.member.id).slice(0, 6) : [];

  const c = o.current;
  const fee = transferFee(o.rules.feeMinor, o.taxRateBps);
  const moving = c.daysLeft !== null ? (c.daysLeft === 1 ? "1 day" : `${c.daysLeft} days`) : `${c.classCredits ?? 0} classes`;
  const header = (
    <BandTail>
      <BandText faint className="text-sm">
        From {o.member.name}
      </BandText>
      <BandText className="text-2xl font-extrabold">Transfer {c.planName}</BandText>
      <BandText faint className="text-sm">
        {moving} left · ends {date(c.endDate)}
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

  const submit = async () => {
    setError(null);
    setErrors({});
    if (who === "member" && !picked) {
      setErrors({ to: "Pick who gets the membership" });
      return;
    }
    try {
      const r = await transfer.mutateAsync({
        membershipId: c.id,
        to: who === "member" && picked ? { kind: "member", memberId: picked.id } : { kind: "new", firstName, lastName, phone, whatsappOptIn },
        feePaidBy,
        payNow: o.rules.feeMinor > 0 ? payNow : "none",
        amount,
        method,
        reference,
        agreed: agreed as true,
      });
      setDone(`${r.receiverName} now has ${r.daysLeft === 1 ? "1 day" : `${r.daysLeft} days`} of ${c.planName}, to ${date(r.endDate)}.${r.fee ? ` Fee invoice ${r.fee.invoiceNumber}: ${fmt(r.fee.paidMinor)} of ${fmt(r.fee.totalMinor)} paid.` : ""}`);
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
          <Text className="text-base text-ink">Transferred. {done}</Text>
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
        <View accessible className="gap-1 rounded-[18px] bg-subtle p-4">
          <Text className="text-sm text-ink">
            The {moving} left move to the new person and still end {date(c.endDate)}. {`${o.member.name}'s membership ends today.`}
          </Text>
          <Text className="text-sm text-muted">
            {o.rules.feeMinor > 0 ? `Transfer fee ${fmt(o.rules.feeMinor)} + tax = ${fmt(fee.totalMinor)}` : "No transfer fee on this plan"}
            {o.rules.maxTransfers > 0 ? ` · transfer ${o.rules.transfersSoFar + 1} of ${o.rules.maxTransfers}` : ""}
          </Text>
        </View>

        <FormCard title="Who gets it">
          <ChipGroup
            a11yLabel="Who gets it"
            options={WHO}
            value={who}
            onChange={(v) => {
              setWho(v);
              setErrors({});
            }}
          />
          {who === "member" ? (
            picked ? (
              <ListRow icon="person-outline" title={picked.name} subtitle="Tap to pick someone else" onPress={() => setPicked(null)} />
            ) : (
              <>
                <TextField label="Search members" value={search} onChangeText={setSearch} placeholder="Name, phone or number" autoCapitalize="words" error={errors.to} />
                {matches.map((m) => (
                  <ListRow key={m.id} icon="person-outline" title={m.name} subtitle={`${m.memberNumber}${m.phone ? ` · ${m.phone}` : ""}`} onPress={() => setPicked({ id: m.id, name: m.name })} />
                ))}
                {term.length >= 2 && !found.isFetching && matches.length === 0 ? <Text className="text-sm text-muted">No member found. Try “Someone new”.</Text> : null}
              </>
            )
          ) : (
            <>
              <TextField label="First name" value={firstName} onChangeText={setFirstName} autoCapitalize="words" error={errors["to.firstName"]} />
              <TextField label="Last name" value={lastName} onChangeText={setLastName} autoCapitalize="words" error={errors["to.lastName"]} />
              <TextField label="Mobile number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" error={errors["to.phone"]} />
              <Tick label="They agree to WhatsApp messages from the gym" checked={whatsappOptIn} onChange={setWhatsappOptIn} />
            </>
          )}
        </FormCard>

        {o.rules.feeMinor > 0 ? (
          <FormCard title={`Fee ${fmt(fee.totalMinor)}`}>
            <ChipGroup label="Who pays the fee" options={PAID_BY} value={feePaidBy} onChange={setFeePaidBy} />
            <ChipGroup a11yLabel="Payment" options={PAY_NOW} value={payNow} onChange={setPayNow} />
            {payNow === "partial" ? <TextField label={`Amount received (${o.currency})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" error={errors.amount} /> : null}
            {payNow !== "none" ? (
              <>
                <ChipGroup label="Method" options={METHODS} value={method} onChange={setMethod} />
                <TextField label={method === "TRANSFER" ? "Transfer / UPI reference" : "Reference (optional)"} value={reference} onChangeText={setReference} autoCapitalize="characters" error={errors.reference} />
              </>
            ) : null}
          </FormCard>
        ) : null}

        <Tick label={`${o.member.name} and the new person both agree to this transfer`} checked={agreed} onChange={setAgreed} error={errors.agreed} />

        <FormError message={error} />
        {!online ? <FormError message="You're offline. Transfers need a connection." /> : null}
        <Button label={o.rules.feeMinor > 0 && payNow === "full" ? `Transfer and take ${fmt(fee.totalMinor)}` : "Transfer membership"} icon="swap-horizontal-outline" onPress={submit} loading={transfer.isPending} disabled={!online || !agreed} />
      </View>
    </ScrollView>
  );
}

function Tick({ label, checked, onChange, error }: { label: string; checked: boolean; onChange: (v: boolean) => void; error?: string }) {
  const { fill, onFill } = useBrand();
  const t = useTheme();
  return (
    <View className="gap-1">
      <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked }} onPress={() => onChange(!checked)} className="min-h-11 flex-row items-center gap-3">
        <View style={checked ? { width: 22, height: 22, borderRadius: 6, backgroundColor: fill } : { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: t.muted }} className="items-center justify-center">
          {checked ? <Ionicons name="checkmark" size={16} color={onFill} /> : null}
        </View>
        <Text className="flex-1 text-sm text-ink">{label}</Text>
      </Pressable>
      {error ? <Text className="text-sm text-bad">{error}</Text> : null}
    </View>
  );
}
