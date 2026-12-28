import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { BandChoice, BandTail } from "@/components/band-header";
import { IconSquare } from "@/components/blocks";
import { StatusChip } from "@/components/status-chip";
import { EmptyState, FormError, Skeleton, useCardStyle } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { date, dateTime, money } from "@/lib/format";
import { useInvoices, usePayments } from "@/lib/member-queries";
import { useTheme } from "@/lib/theme";

const METHOD = { CASH: "Cash", CARD: "Card", TRANSFER: "Bank transfer / UPI", ONLINE: "Online" } as const;
const INVOICE_STATUS = {
  PAID: { label: "Paid", tone: "green" },
  OPEN: { label: "Due", tone: "amber" },
  OVERDUE: { label: "Overdue", tone: "red" },
  VOID: { label: "Void", tone: "zinc" },
} as const;

const TABS = [
  { value: "payments", label: "Payments" },
  { value: "invoices", label: "Invoices" },
] as const;

/** Your payments and invoices (newest first, loads more as you scroll). */
export default function PaymentsScreen() {
  const [tab, setTab] = useState<"payments" | "invoices">("payments");
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const router = useRouter();
  const payments = usePayments();
  const invoices = useInvoices();
  const q = tab === "payments" ? payments : invoices;
  const t = useTheme();
  const card = useCardStyle();

  const band = (
    <BandTail>
      <BandChoice label="Show" options={TABS} value={tab} onChange={setTab} variant="segments" />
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
    ListFooterComponent: q.isFetchingNextPage ? <ActivityIndicator color={t.muted} className="py-4" /> : null,
  };

  if (q.isPending)
    return (
      <View className="flex-1 bg-page">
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
      <View className="flex-1 bg-page">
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
              style={card}
              className="flex-row items-center gap-3 rounded-[22px] bg-card p-3 active:opacity-80"
            >
              <IconSquare icon="wallet" size={40} />
              <View className="flex-1">
                <Text className="text-base font-bold tabular-nums text-ink">{money(p.amountMinor, p.currency)}</Text>
                <Text className="text-sm text-muted">
                  {METHOD[p.method]} · {dateTime(p.receivedAt, tz)}
                  {p.invoice ? ` · ${p.invoice.number}` : ""}
                </Text>
                {p.refundedMinor ? <Text className="text-sm text-warn">{money(p.refundedMinor, p.currency)} refunded</Text> : null}
              </View>
              {p.invoice ? <Ionicons name="chevron-forward" size={18} color={t.muted} /> : null}
            </Pressable>
          )}
        />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-page">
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
              style={card}
              className="flex-row items-center gap-3 rounded-[22px] bg-card p-3 active:opacity-80"
            >
              <IconSquare icon="document-text" size={40} />
              <View className="flex-1">
                <Text className="text-base font-bold text-ink">
                  {i.number} · {money(i.totalMinor, i.currency)}
                </Text>
                <Text className="text-sm text-muted">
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
