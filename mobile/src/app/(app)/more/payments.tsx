import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { BandTail } from "@/components/band-header";
import { IconSquare } from "@/components/blocks";
import { StatusChip } from "@/components/status-chip";
import { EmptyState, FormError, Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { date, dateTime, money } from "@/lib/format";
import { useInvoices, usePayments } from "@/lib/member-queries";
import { withAlpha } from "@/lib/palette";

const METHOD = { CASH: "Cash", CARD: "Card", TRANSFER: "Bank transfer / UPI", ONLINE: "Online" } as const;
const INVOICE_STATUS = {
  PAID: { label: "Paid", tone: "green" },
  OPEN: { label: "Due", tone: "amber" },
  OVERDUE: { label: "Overdue", tone: "red" },
  VOID: { label: "Void", tone: "zinc" },
} as const;

/** Payments / Invoices, on the band: the chosen one is white. */
function Segmented({ value, onChange }: { value: "payments" | "invoices"; onChange: (v: "payments" | "invoices") => void }) {
  const { onBrand, brandText } = useBrand();
  return (
    <View accessibilityRole="tablist" style={{ backgroundColor: withAlpha(onBrand, 0.18) }} className="flex-row rounded-[14px] p-1">
      {(["payments", "invoices"] as const).map((k) => {
        const on = value === k;
        return (
          <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(k)} className={`min-h-11 flex-1 items-center justify-center rounded-[10px] ${on ? "bg-white" : ""}`}>
            <Text style={{ color: on ? brandText : onBrand }} className={`text-base ${on ? "font-bold" : "font-medium"}`}>
              {k === "payments" ? "Payments" : "Invoices"}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Your payments and invoices (newest first, loads more as you scroll). */
export default function PaymentsScreen() {
  const [tab, setTab] = useState<"payments" | "invoices">("payments");
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const router = useRouter();
  const payments = usePayments();
  const invoices = useInvoices();
  const q = tab === "payments" ? payments : invoices;

  const band = (
    <BandTail>
      <Segmented value={tab} onChange={setTab} />
    </BandTail>
  );
  const header = q.error ? <FormError message={errorMessage(q.error)} /> : null;

  const common = {
    className: "flex-1",
    contentContainerClassName: "gap-2 p-4 pb-10",
    refreshControl: <RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()} />,
    onEndReached: () => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage(),
    onEndReachedThreshold: 0.5,
    ListHeaderComponent: header,
    ListFooterComponent: q.isFetchingNextPage ? <ActivityIndicator className="py-4" /> : null,
  };

  if (q.isPending)
    return (
      <View className="flex-1 bg-zinc-100">
        {band}
        <View className="gap-3 p-4">
          {header}
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </View>
      </View>
    );

  if (tab === "payments") {
    return (
      <View className="flex-1 bg-zinc-100">
        {band}
        <FlatList
          {...common}
          data={payments.data?.pages.flatMap((p) => p.items) ?? []}
          keyExtractor={(p) => p.id}
          ListEmptyComponent={<EmptyState icon="wallet-outline" title="No payments yet" />}
          renderItem={({ item: p }) => (
            <Pressable
              disabled={!p.invoice}
              accessibilityRole={p.invoice ? "button" : undefined}
              accessibilityLabel={`${money(p.amountMinor, p.currency)} by ${METHOD[p.method]}, ${dateTime(p.receivedAt, tz)}${p.refundedMinor ? `, ${money(p.refundedMinor, p.currency)} refunded` : ""}`}
              onPress={() => p.invoice && router.push({ pathname: "/more/invoice/[invoiceId]", params: { invoiceId: p.invoice.id } })}
              className="flex-row items-center gap-3 rounded-2xl bg-white p-3 active:opacity-80"
            >
              <IconSquare icon="wallet" topic="money" size={40} />
              <View className="flex-1">
                <Text className="text-base font-bold text-zinc-900">{money(p.amountMinor, p.currency)}</Text>
                <Text className="text-sm text-zinc-500">
                  {METHOD[p.method]} · {dateTime(p.receivedAt, tz)}
                  {p.invoice ? ` · ${p.invoice.number}` : ""}
                </Text>
                {p.refundedMinor ? <Text className="text-sm text-amber-700">{money(p.refundedMinor, p.currency)} refunded</Text> : null}
              </View>
              {p.invoice ? <Ionicons name="chevron-forward" size={18} color="#a1a1aa" /> : null}
            </Pressable>
          )}
        />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-zinc-100">
      {band}
      <FlatList
        {...common}
        data={invoices.data?.pages.flatMap((p) => p.items) ?? []}
        keyExtractor={(i) => i.id}
        ListEmptyComponent={<EmptyState icon="document-text-outline" title="No invoices yet" />}
        renderItem={({ item: i }) => {
          const s = INVOICE_STATUS[i.status];
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Invoice ${i.number}, ${money(i.totalMinor, i.currency)}, ${s.label}`}
              onPress={() => router.push({ pathname: "/more/invoice/[invoiceId]", params: { invoiceId: i.id } })}
              className="flex-row items-center gap-3 rounded-2xl bg-white p-3 active:opacity-80"
            >
              <IconSquare icon="document-text" topic={i.status === "PAID" ? "money" : i.status === "VOID" ? "neutral" : "dues"} size={40} />
              <View className="flex-1">
                <Text className="text-base font-bold text-zinc-900">
                  {i.number} · {money(i.totalMinor, i.currency)}
                </Text>
                <Text className="text-sm text-zinc-500">
                  {i.description ?? "Membership"} · due {date(i.dueDate)}
                </Text>
              </View>
              <StatusChip label={s.label} tone={s.tone} />
            </Pressable>
          );
        }}
      />
    </View>
  );
}
