import { useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { addMonths, EXPENSE_METHOD_LABELS, EXPENSE_STATUS_LABELS, monthLabel, monthOf } from "@fitcrm/shared/domain/expenses";
import { BandTail } from "@/components/band-header";
import { Section, Stat, StatStrip } from "@/components/blocks";
import { StatusChip } from "@/components/status-chip";
import { Text } from "@/components/text";
import { Button, Card, EmptyState, FormError, Skeleton, TextField } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { useTheme } from "@/lib/theme";
import { errorMessage } from "@/lib/errors";
import { useApproveExpense, useDeclineExpense, useExpenses, type ExpenseList, type ExpenseRow } from "@/lib/expense-queries";
import { dayMonth, wholeMoney } from "@/lib/format";

/** Expenses: this month's list, what waits for the owner, and (front desk) what the owner declined. */
export default function ExpensesScreen() {
  const router = useRouter();
  const { gym } = useSession();
  const [month, setMonth] = useState<string | undefined>(undefined);
  const list = useExpenses(month);
  const d = list.data;
  const shown = month ?? (d ? d.month : undefined);
  const thisMonth = d ? monthOf(d.today) : undefined;

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="pb-10" refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />}>
      <BandTail />
      <View className="gap-4 p-4">
        <View className="flex-row items-center justify-between">
          <Button compact variant="ghost" icon="chevron-back" label="" a11yLabel="Previous month" disabled={!shown} onPress={() => shown && setMonth(addMonths(shown, -1))} />
          <Text className="text-lg font-bold text-ink">{shown ? monthLabel(shown) : " "}</Text>
          <Button compact variant="ghost" icon="chevron-forward" label="" a11yLabel="Next month" disabled={!shown || shown === thisMonth} onPress={() => shown && setMonth(addMonths(shown, 1))} />
        </View>

        {gym?.access.writable ? <Button label="Add expense" icon="add" onPress={() => router.push("/more/expenses/add")} /> : null}

        {!d ? list.isPending ? <Skeleton className="h-48 w-full rounded-[18px]" /> : <FormError message={errorMessage(list.error)} /> : <Body d={d} />}
      </View>
    </ScrollView>
  );
}

function Body({ d }: { d: ExpenseList }) {
  const declined = d.rows.filter((r) => r.status === "DECLINED");
  const waiting = d.canApprove ? [] : d.rows.filter((r) => r.status === "PENDING");
  const saved = d.rows.filter((r) => r.status === "APPROVED");
  const s = d.summary;
  return (
    <>
      {s ? (
        <StatStrip>
          <Stat value={wholeMoney(s.spentMinor, d.currency)} label="Spent" />
          <Stat value={wholeMoney(s.previousMinor, d.currency)} label="Month before" divider />
          <Stat value={s.billsDue.count ? wholeMoney(s.billsDue.totalMinor, d.currency) : "None"} label="Bills this week" divider />
        </StatStrip>
      ) : null}

      {d.canApprove && d.pending.length ? (
        <Section title={`Waiting for you (${d.pending.length})`}>
          <View className="gap-3">
            {d.pending.map((r) => (
              <ApprovalCard key={r.id} row={r} currency={d.currency} />
            ))}
          </View>
        </Section>
      ) : null}

      {declined.length ? (
        <Section title="Declined">
          <Card className="gap-0 overflow-hidden rounded-[18px] p-0">
            {declined.map((r) => (
              <Row key={r.id} row={r} currency={d.currency} />
            ))}
          </Card>
        </Section>
      ) : null}

      {waiting.length ? (
        <Section title="Waiting for the owner">
          <Card className="gap-0 overflow-hidden rounded-[18px] p-0">
            {waiting.map((r) => (
              <Row key={r.id} row={r} currency={d.currency} />
            ))}
          </Card>
        </Section>
      ) : null}

      <Section title={d.canManage ? "Saved this month" : "Added by you"} right={<Text className="text-sm font-bold text-ink">{wholeMoney(d.approvedTotalMinor, d.currency)}</Text>}>
        {saved.length ? (
          <Card className="gap-0 overflow-hidden rounded-[18px] p-0">
            {saved.map((r) => (
              <Row key={r.id} row={r} currency={d.currency} />
            ))}
          </Card>
        ) : (
          <EmptyState icon="receipt-outline" title="No expenses this month" description="Rent, salary, EB bill, repairs: add them as you pay." />
        )}
      </Section>
    </>
  );
}

function Row({ row: r, currency }: { row: ExpenseRow; currency: string }) {
  const t = useTheme();
  const tone = r.status === "DECLINED" ? "red" : r.status === "PENDING" ? "amber" : null;
  return (
    <View className="gap-1 border-b border-line px-4 py-3" accessible accessibilityLabel={`${r.title ?? r.category.name}, ${wholeMoney(r.amountMinor, currency)}, ${dayMonth(r.spentOn)}, ${EXPENSE_STATUS_LABELS[r.status]}`}>
      <View className="flex-row items-center gap-2">
        <Text className="flex-1 text-base font-semibold text-ink" numberOfLines={1}>
          {r.title ?? r.category.name}
        </Text>
        <Text className="text-base font-bold text-ink">{wholeMoney(r.amountMinor, currency)}</Text>
      </View>
      <View className="flex-row items-center gap-2">
        <Text className="flex-1 text-sm text-muted" numberOfLines={1}>
          {[dayMonth(r.spentOn), r.category.name, r.vendor?.name, EXPENSE_METHOD_LABELS[r.method]].filter(Boolean).join(", ")}
        </Text>
        {r.receipt ? <Ionicons name="image-outline" size={16} color={t.muted} accessibilityLabel="Bill photo added" /> : null}
        {tone ? <StatusChip label={EXPENSE_STATUS_LABELS[r.status]} tone={tone} /> : null}
      </View>
      {r.status === "DECLINED" && r.declineReason ? <Text className="text-sm text-bad">{`Owner: ${r.declineReason}`}</Text> : null}
    </View>
  );
}

function ApprovalCard({ row: r, currency }: { row: ExpenseRow; currency: string }) {
  const approve = useApproveExpense();
  const decline = useDeclineExpense();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const busy = approve.isPending || decline.isPending;
  return (
    <Card className="gap-3 rounded-[18px]">
      <View className="flex-row items-start gap-2">
        <View className="flex-1 gap-0.5">
          <Text className="text-base font-semibold text-ink">{r.title ?? r.category.name}</Text>
          <Text className="text-sm text-muted">{[dayMonth(r.spentOn), r.category.name, r.vendor?.name, `by ${r.addedBy}`].filter(Boolean).join(", ")}</Text>
        </View>
        <Text className="text-lg font-bold text-ink">{wholeMoney(r.amountMinor, currency)}</Text>
      </View>
      {!r.receipt ? <Text className="text-sm text-muted">No bill photo</Text> : null}
      {declining ? (
        <>
          <TextField label="Why are you declining it?" value={reason} onChangeText={setReason} maxLength={200} placeholder="Not a gym expense" autoFocus />
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Button compact variant="soft" label="Cancel" onPress={() => setDeclining(false)} disabled={busy} />
            </View>
            <View className="flex-1">
              <Button compact variant="danger" label="Decline" loading={decline.isPending} disabled={!reason.trim()} onPress={() => decline.mutate({ expenseId: r.id, reason: reason.trim() })} />
            </View>
          </View>
        </>
      ) : (
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Button compact variant="soft" icon="close" label="Decline" onPress={() => setDeclining(true)} disabled={busy} />
          </View>
          <View className="flex-1">
            <Button compact icon="checkmark" label="Approve" loading={approve.isPending} disabled={busy} onPress={() => approve.mutate(r.id)} />
          </View>
        </View>
      )}
      <FormError message={approve.error || decline.error ? errorMessage(approve.error ?? decline.error) : null} />
    </Card>
  );
}
