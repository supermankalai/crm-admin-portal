import { View } from "react-native";
import { useRouter } from "expo-router";
import { monthName } from "@fitcrm/shared/domain/expenses";
import { IconSquare } from "@/components/blocks";
import { PressScale } from "@/components/motion";
import { StatusChip } from "@/components/status-chip";
import { Text } from "@/components/text";
import { useCardStyle } from "@/components/ui";
import type { ProfitSnapshot } from "@/lib/expense-queries";
import { dayMonth, wholeMoney } from "@/lib/format";
import { openInMore } from "@/nav/more-links";

/**
 * The owner's profit on Home: this month so far (collected minus paid out), last month's profit,
 * the next bills due and what's waiting for approval. The whole card opens Expenses.
 */
export function ProfitCard({ p }: { p: ProfitSnapshot }) {
  const router = useRouter();
  const card = useCardStyle();
  const c = p.current;
  const so = `${monthName(c.month)} so far`;
  const profit = wholeMoney(c.profitMinor, p.currency);
  const lastLine = `${monthName(p.previous.month)} profit ${wholeMoney(p.previous.profitMinor, p.currency)}`;
  const bills = p.billsDue.slice(0, 2);
  const label = [`Profit, ${so}: ${profit}`, `collected ${wholeMoney(c.collectedMinor, p.currency)}, paid out ${wholeMoney(c.spentMinor, p.currency)}`, lastLine, p.pendingApprovals ? `${p.pendingApprovals} waiting for you` : null].filter(Boolean).join(". ");
  return (
    <PressScale accessibilityRole="button" accessibilityLabel={`${label}. Open expenses`} onPress={() => openInMore(router, "/more/expenses")} style={card} className="gap-3 rounded-[22px] bg-card p-4">
      <View className="flex-row items-center gap-3.5">
        <IconSquare icon="trending-up-outline" size={44} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-[13px] font-medium text-muted">{so}</Text>
          <Text className={`text-[22px] font-extrabold tabular-nums ${c.profitMinor < 0 ? "text-bad" : "text-ink"}`}>{profit}</Text>
        </View>
        {p.pendingApprovals ? <StatusChip label={`${p.pendingApprovals} waiting for you`} tone="amber" dot /> : null}
      </View>
      <View className="flex-row gap-4">
        <View className="flex-1">
          <Text className="text-xs text-muted">Collected</Text>
          <Text className="text-[15px] font-bold tabular-nums text-ink">{wholeMoney(c.collectedMinor, p.currency)}</Text>
        </View>
        <View className="flex-1">
          <Text className="text-xs text-muted">Paid out</Text>
          <Text className="text-[15px] font-bold tabular-nums text-ink">{wholeMoney(c.spentMinor, p.currency)}</Text>
        </View>
      </View>
      <Text className="text-[13px] font-medium text-muted">{lastLine}</Text>
      {bills.length ? (
        <View className="gap-1.5 border-t border-line pt-2.5">
          {bills.map((b) => (
            <View key={`${b.id}-${b.dueOn}`} className="flex-row items-center gap-2">
              <Text className="min-w-0 flex-1 text-[13px] text-ink" numberOfLines={1}>{`${b.name}, due ${dayMonth(b.dueOn)}`}</Text>
              {b.leftMinor !== null ? <Text className="text-[13px] font-semibold tabular-nums text-ink">{wholeMoney(b.leftMinor, p.currency)}</Text> : <Text className="text-[13px] text-muted">Amount not set</Text>}
            </View>
          ))}
        </View>
      ) : null}
    </PressScale>
  );
}
