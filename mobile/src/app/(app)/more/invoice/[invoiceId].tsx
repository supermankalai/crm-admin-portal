import { ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useLocalSearchParams } from "expo-router";
import { BandTail, BandText, OVERLAP } from "@/components/band-header";
import { IconSquare, SectionHeading } from "@/components/blocks";
import { StatusChip } from "@/components/status-chip";
import { Card, FormError, Skeleton } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { date, dateTime, money } from "@/lib/format";
import { useInvoice } from "@/lib/member-queries";

const STATUS = { PAID: { label: "Paid", tone: "green" }, OPEN: { label: "Due", tone: "amber" }, OVERDUE: { label: "Overdue", tone: "red" }, VOID: { label: "Void", tone: "zinc" } } as const;
const METHOD = { CASH: "Cash", CARD: "Card", TRANSFER: "Bank transfer / UPI", ONLINE: "Online" } as const;

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View className="flex-row justify-between py-1">
      <Text className={`text-base ${strong ? "font-semibold text-zinc-900" : "text-zinc-600"}`}>{label}</Text>
      <Text className={`text-base tabular-nums ${strong ? "font-semibold text-zinc-900" : "text-zinc-900"}`}>{value}</Text>
    </View>
  );
}

/** One of your invoices with its payments. */
export default function InvoiceScreen() {
  const { invoiceId } = useLocalSearchParams<{ invoiceId: string }>();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useInvoice(invoiceId);
  const i = q.data;

  return (
    <ScrollView className="flex-1 bg-zinc-100" contentContainerClassName="pb-10">
      <BandTail overlap={!!i}>
        {i ? (
          <View className="gap-0.5">
            <BandText faint className="text-sm">
              {i.status === "PAID" || i.status === "VOID" ? "Total" : "Still to pay"}
            </BandText>
            <BandText className="text-[34px] font-bold">{money(i.status === "PAID" || i.status === "VOID" ? i.totalMinor : i.totalMinor - i.amountPaidMinor, i.currency)}</BandText>
          </View>
        ) : null}
      </BandTail>
      <View className="gap-4 px-4" style={i ? { marginTop: -OVERLAP } : { paddingTop: 16 }}>
        {q.isPending ? (
          <Card className="gap-2">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton />
            <Skeleton />
          </Card>
        ) : q.error || !i ? (
          <FormError message={errorMessage(q.error)} />
        ) : (
          <>
            <Card lifted className="gap-1">
              <View className="flex-row items-start gap-3">
                <IconSquare icon="document-text" topic={i.status === "PAID" ? "money" : i.status === "VOID" ? "neutral" : "dues"} size={40} />
                <View className="flex-1">
                  <Text accessibilityRole="header" className="text-xl font-bold text-zinc-900">
                    {i.number}
                  </Text>
                  <Text className="text-sm text-zinc-500">
                    Issued {dateTime(i.issuedAt, tz)} · due {date(i.dueDate)}
                  </Text>
                </View>
                <StatusChip label={STATUS[i.status].label} tone={STATUS[i.status].tone} />
              </View>
              <Text className="mt-2 text-base font-medium text-zinc-800">{i.description ?? "Membership"}</Text>
            </Card>
            <Card className="gap-1">
              <SectionHeading icon="calculator" topic="money" title="Amounts" />
              <Row label="Subtotal" value={money(i.subtotalMinor, i.currency)} />
              <Row label="Tax" value={money(i.taxMinor, i.currency)} />
              <Row label="Total" value={money(i.totalMinor, i.currency)} strong />
              <Row label="Paid" value={money(i.amountPaidMinor, i.currency)} />
              {i.totalMinor > i.amountPaidMinor && i.status !== "VOID" ? <Row label="Still to pay" value={money(i.totalMinor - i.amountPaidMinor, i.currency)} strong /> : null}
            </Card>
            {i.payments.length ? (
              <Card className="gap-2">
                <SectionHeading icon="wallet" topic="money" title="Payments" />
                {i.payments.map((p) => (
                  <View key={p.id} className="flex-row justify-between">
                    <Text className="text-base text-zinc-600">
                      {dateTime(p.receivedAt, tz)} · {METHOD[p.method]}
                    </Text>
                    <Text className="text-base tabular-nums text-zinc-900">{money(p.amountMinor, p.currency)}</Text>
                  </View>
                ))}
              </Card>
            ) : null}
            <Card className="gap-0.5">
              <View className="mb-1.5">
                <SectionHeading icon="business" topic="members" title={i.gym.name} />
              </View>
              {i.gym.address ? <Text className="text-sm text-zinc-500">{i.gym.address}</Text> : null}
              {i.gym.email ? <Text className="text-sm text-zinc-500">{i.gym.email}</Text> : null}
              {i.gym.phone ? <Text className="text-sm text-zinc-500">{i.gym.phone}</Text> : null}
            </Card>
          </>
        )}
      </View>
    </ScrollView>
  );
}
