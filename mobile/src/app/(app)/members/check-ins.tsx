import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { addDays } from "@fitcrm/shared/domain/dates";
import { BandTail, BandText } from "@/components/band-header";
import { FilterChips, InitialsAvatar } from "@/components/blocks";
import { StatusChip } from "@/components/status-chip";
import { Text } from "@/components/text";
import { EmptyState, FormError, Skeleton, useCardStyle } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { dayTitle, hourOf } from "@/lib/door";
import { errorMessage } from "@/lib/errors";
import { time } from "@/lib/format";
import { useStaffCheckIns, type DoorResult, type StaffCheckIns } from "@/lib/staff-queries";
import { useTheme } from "@/lib/theme";

type Item = StaffCheckIns["items"][number];

/** The door log for one day: everyone let in or turned away, newest first, grouped by hour. */
export default function CheckInsScreen() {
  const router = useRouter();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const t = useTheme();
  const card = useCardStyle();
  const [date, setDate] = useState<string | undefined>(undefined);
  const [result, setResult] = useState<DoorResult>("all");
  const q = useStaffCheckIns(date, result);
  const first = q.data?.pages[0];
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  // The gym's today, as the server last said it; the day shown is the one asked for, so a
  // second tap steps again even before the first day has loaded.
  const [today, setToday] = useState<string | undefined>(undefined);
  if (first?.today && first.today !== today) setToday(first.today);
  const day = date ?? today;
  const isToday = !!day && day === today;
  const stale = q.isPlaceholderData;
  const s = stale ? undefined : first?.summary;
  const options: { value: DoorResult; label: string }[] = [
    { value: "all", label: s ? `All ${s.visits}` : "All" },
    { value: "in", label: s ? `Let in ${s.allowed}` : "Let in" },
    { value: "out", label: s ? `Turned away ${s.denied}` : "Turned away" },
  ];
  const step = (dir: -1 | 1) => {
    if (!today) return;
    setDate((prev) => {
      const next = addDays(prev ?? today, dir);
      return next >= today ? undefined : next;
    });
  };

  return (
    <FlatList
      className="flex-1 bg-page"
      contentContainerClassName="pb-10"
      data={q.isPending ? [] : items}
      style={stale ? { opacity: 0.5 } : undefined}
      keyExtractor={(i) => i.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()} />}
      onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
      onEndReachedThreshold={0.5}
      ListHeaderComponent={
        <View className="gap-3 pb-3">
          <BandTail>
            <View className="flex-row items-center gap-3">
              <Pressable accessibilityRole="button" accessibilityLabel="Earlier day" onPress={() => step(-1)} disabled={!day} className="size-11 items-center justify-center rounded-full border border-line bg-card">
                <Ionicons name="chevron-back" size={20} color={t.ink} />
              </Pressable>
              <View className="flex-1 items-center">
                <BandText header className="text-[17px] font-bold">
                  {day && today ? dayTitle(day, today) : " "}
                </BandText>
                <BandText faint className="text-sm">
                  {s ? `${s.visits} ${s.visits === 1 ? "visit" : "visits"} · ${s.denied} turned away` : " "}
                </BandText>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Later day"
                accessibilityState={{ disabled: isToday || !day }}
                onPress={() => step(1)}
                disabled={isToday || !day}
                className={`size-11 items-center justify-center rounded-full border border-line bg-card ${isToday ? "opacity-40" : ""}`}
              >
                <Ionicons name="chevron-forward" size={20} color={t.ink} />
              </Pressable>
            </View>
          </BandTail>
          <FilterChips label="Show" options={options} value={result} onChange={setResult} />
          {q.isPending ? (
            <View className="gap-3 px-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-16 w-full rounded-[22px]" />
              ))}
            </View>
          ) : q.error && !first ? (
            <View className="px-4">
              <FormError message={errorMessage(q.error)} />
            </View>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        q.isPending || (q.error && !first) ? null : (
          <EmptyState
            icon="footsteps-outline"
            title={result === "out" ? "Nobody was turned away" : "No check-ins"}
            description={result === "all" ? "Fingerprint, QR and desk check-ins show up here as they happen." : "Try another filter."}
          />
        )
      }
      ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator color={t.muted} className="py-4" /> : null}
      renderItem={({ item, index }) => {
        const hour = hourOf(item.at, tz);
        const newHour = index === 0 || hourOf(items[index - 1].at, tz) !== hour;
        return (
          <View className="px-4">
            {newHour ? (
              <Text accessibilityRole="header" className="px-1 pb-1.5 pt-3 text-xs font-bold text-muted">
                {hour}
              </Text>
            ) : null}
            <CheckInRow item={item} tz={tz} card={card} onOpen={() => router.push({ pathname: "/members/[memberId]", params: { memberId: item.member.id } })} />
          </View>
        );
      }}
    />
  );
}

function CheckInRow({ item, tz, card, onOpen }: { item: Item; tz: string; card: ReturnType<typeof useCardStyle>; onOpen: () => void }) {
  const at = time(item.at, tz);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.member.name}, ${item.result}, ${at}, ${item.how}, ${item.note.text}`}
      accessibilityHint="Opens the member"
      onPress={onOpen}
      style={card}
      className="mb-2 min-h-16 flex-row items-center gap-3 rounded-[20px] bg-card px-4 py-3 active:opacity-80"
    >
      <InitialsAvatar name={item.member.name} size={40} />
      <View className="min-w-0 flex-1">
        <Text numberOfLines={1} className="text-[15px] font-semibold text-ink">
          {item.member.name}
        </Text>
        <Text numberOfLines={1} className="text-[13px] text-muted">
          {item.how} · <Text className={item.note.tone === "warn" ? "font-semibold text-warn" : "text-muted"}>{item.note.text}</Text>
        </Text>
      </View>
      <View className="items-end gap-1">
        <Text className="text-xs tabular-nums text-muted">{at}</Text>
        <StatusChip label={item.result} tone={item.allowed ? "green" : "red"} />
      </View>
    </Pressable>
  );
}
