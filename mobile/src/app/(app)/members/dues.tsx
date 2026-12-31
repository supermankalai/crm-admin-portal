import { useState } from "react";
import { Linking, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import { BandTail, BandText } from "@/components/band-header";
import { FilterChips, InitialsAvatar, Stat, StatStrip } from "@/components/blocks";
import { StatusChip } from "@/components/status-chip";
import { Button, EmptyState, FormError, ListRow, Skeleton, useCardStyle } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { errorMessage } from "@/lib/errors";
import { date, wholeMoney } from "@/lib/format";
import { useStaffDues, type DuesView, type StaffDues } from "@/lib/staff-queries";

type Row = StaffDues["rows"][number];
const TONE = { bad: "red", warn: "amber", muted: "zinc" } as const;

/** Pending payments: everyone who still owes money, overdue first, with a WhatsApp reminder and Collect. */
export default function DuesScreen() {
  const router = useRouter();
  const [view, setView] = useState<DuesView>("all");
  const q = useStaffDues(view);
  const d = q.data;
  const views: { value: DuesView; label: string }[] = [
    { value: "all", label: d ? `All ${d.counts.all}` : "All" },
    { value: "overdue", label: d ? `Overdue ${d.counts.overdue}` : "Overdue" },
    { value: "soon", label: d ? `Not yet due ${d.counts.soon}` : "Not yet due" },
  ];

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="pb-10" refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}>
      <BandTail>
        <BandText faint className="text-sm">
          Still to collect
        </BandText>
        <BandText className="text-[38px] font-bold leading-[46px]">{d ? wholeMoney(d.totals.pendingMinor, d.currency) : " "}</BandText>
      </BandTail>
      <View className="mt-3 gap-4 px-4">
      {q.isPending ? (
        <>
          <Skeleton className="h-[76px] w-full rounded-[22px]" />
          <Skeleton className="h-40 w-full rounded-[22px]" />
        </>
      ) : !d ? (
        <FormError message={errorMessage(q.error)} />
      ) : (
        <>
          <StatStrip>
            <Stat value={wholeMoney(d.totals.overdueMinor, d.currency)} label={`overdue, ${d.totals.overdueMembers} ${d.totals.overdueMembers === 1 ? "member" : "members"}`} />
            <Stat value={wholeMoney(d.totals.dueSoonMinor, d.currency)} label="not yet due" divider />
            <Stat value={String(d.totals.members)} label={d.totals.members === 1 ? "member owes" : "members owe"} />
          </StatStrip>
          <View className="-mx-4">
            <FilterChips label="Show" options={views} value={view} onChange={setView} />
          </View>
          {d.rows.length === 0 ? (
            <EmptyState icon="checkmark-circle-outline" title={view === "all" ? "Nobody owes anything" : "Nobody here"} description={view === "all" ? "Every invoice is paid." : "Try another filter."} />
          ) : (
            d.rows.map((r) => <DueCard key={r.memberId} row={r} currency={d.currency} canRecord={d.canRecord} onOpen={() => router.push({ pathname: "/members/[memberId]", params: { memberId: r.memberId } })} onCollect={(i) => router.push({ pathname: "/members/pay", params: { memberId: r.memberId, invoiceId: i.id, number: i.number, due: String(i.pendingMinor), currency: d.currency } })} />)
          )}
        </>
      )}
      </View>
    </ScrollView>
  );
}

function DueCard({ row: r, currency, canRecord, onOpen, onCollect }: { row: Row; currency: string; canRecord: boolean; onOpen: () => void; onCollect: (invoice: Row["invoices"][number]) => void }) {
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const card = useCardStyle();
  const one = r.invoices.length === 1 ? r.invoices[0] : null;
  return (
    <View className="overflow-hidden rounded-[22px] bg-card" style={card}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${r.name}, ${wholeMoney(r.pendingMinor, currency)} pending, ${r.due.text}`} accessibilityHint="Opens the member" onPress={onOpen} className="flex-row items-center gap-3 px-4 pt-4">
        <InitialsAvatar name={r.name} />
        <View className="flex-1">
          <Text className="text-base font-semibold text-ink">{r.name}</Text>
          <Text className="text-sm text-muted">{r.memberNumber}</Text>
        </View>
        <View className="items-end gap-1">
          <Text className="text-lg font-bold text-ink">{wholeMoney(r.pendingMinor, currency)}</Text>
          <StatusChip label={r.due.text} tone={TONE[r.due.tone]} />
        </View>
      </Pressable>
      <Text className="px-4 pt-1.5 text-sm text-muted">
        {wholeMoney(r.paidMinor, currency)} paid of {wholeMoney(r.totalMinor, currency)}
        {r.invoices.length > 1 ? ` · ${r.invoices.length} invoices` : ""}
      </Text>
      {r.invoices.length > 1 ? (
        <>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((v) => !v)} className="min-h-11 justify-center px-4">
            <Text className="text-sm font-semibold text-ink">{open ? "Hide invoices" : "Show invoices"}</Text>
          </Pressable>
          {open
            ? r.invoices.map((i) => (
                <ListRow
                  key={i.id}
                  title={`${i.number} · ${wholeMoney(i.pendingMinor, currency)} due`}
                  subtitle={`${i.description} · ${i.overdue ? "overdue since" : "due"} ${date(i.dueDate)}`}
                  onPress={canRecord && online ? () => onCollect(i) : undefined}
                  accessibilityHint={canRecord ? "Collect this invoice" : undefined}
                />
              ))
            : null}
        </>
      ) : null}
      <View className="flex-row gap-2 p-4 pt-3">
        {r.reminderUrl ? (
          <View className="flex-1">
            <Button label="Remind" variant="secondary" icon="logo-whatsapp" onPress={() => Linking.openURL(r.reminderUrl!)} />
          </View>
        ) : null}
        {canRecord && one ? (
          <View className="flex-1">
            <Button label="Collect" icon="cash-outline" onPress={() => onCollect(one)} disabled={!online} />
          </View>
        ) : null}
      </View>
    </View>
  );
}
