import { useMemo } from "react";
import { Alert, Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { BandPill } from "@/components/band-header";
import { IconSquare, SectionHeading } from "@/components/blocks";
import { Screen } from "@/components/screen";
import { StatusChip } from "@/components/status-chip";
import { EmptyState, FormError, Skeleton } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { hasStarted, PT_STATUS, scheduleSubtitle, scheduleTitle } from "@/lib/fitness";
import { JoinLiveButton } from "@/components/live-join";
import { useTrainerSchedule, useUpdateSession, type ScheduleItem } from "@/lib/fitness-queries";
import { dayLabel, localDay, time } from "@/lib/format";
import { withAlpha } from "@/lib/palette";

/** The trainer's next 7 days: classes they teach, personal training sessions and shifts. */
export default function ScheduleTab() {
  const router = useRouter();
  const online = useOnline();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useTrainerSchedule();
  const update = useUpdateSession();

  const days = useMemo(() => {
    const groups = new Map<string, ScheduleItem[]>();
    for (const item of q.data?.items ?? []) {
      const key = localDay(item.startsAt, tz);
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    return [...groups.entries()];
  }, [q.data, tz]);

  const openPt = (item: Extract<ScheduleItem, { kind: "pt" }>) => {
    const close = (status: "COMPLETED" | "NO_SHOW" | "CANCELLED") => update.mutate({ id: item.id, status });
    const started = hasStarted(item.startsAt);
    Alert.alert(`PT with ${item.member.name}`, `${dayLabel(item.startsAt, tz)} · ${time(item.startsAt, tz)}${item.focus ? `\n${item.focus}` : ""}`, [
      { text: "Open client", onPress: () => router.push({ pathname: "/clients/[memberId]", params: { memberId: item.member.id } }) },
      ...(item.status === "SCHEDULED" && online
        ? [
            ...(started ? [{ text: "Mark done", onPress: () => close("COMPLETED") }, { text: "Mark no-show", onPress: () => close("NO_SHOW") }] : []),
            { text: "Cancel session", style: "destructive" as const, onPress: () => close("CANCELLED") },
          ]
        : []),
      { text: "Close", style: "cancel" },
    ]);
  };

  return (
    <Screen title="Schedule" onRefresh={() => q.refetch()} hero={<BandPill>Next 7 days</BandPill>}>
      <FormError message={update.error ? errorMessage(update.error) : null} />
      {q.isPending ? (
        [0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full" />)
      ) : q.error && !q.data ? (
        <FormError message={errorMessage(q.error)} />
      ) : days.length === 0 ? (
        <EmptyState icon="calendar-outline" title="Nothing scheduled this week" description="Your classes, PT sessions and shifts for the next 7 days appear here." />
      ) : (
        days.map(([day, items]) => (
          <View key={day} className="gap-2">
            <SectionHeading icon="calendar" topic="checkins" title={dayLabel(items[0].startsAt, tz)} />
            {items.map((item) => {
              const pt = item.kind === "pt" ? PT_STATUS[item.status as keyof typeof PT_STATUS] : null;
              const onPress =
                item.kind === "class" ? () => router.push({ pathname: "/classes/[sessionId]", params: { sessionId: item.id } }) : item.kind === "pt" ? () => openPt(item) : undefined;
              const live = item.kind !== "shift" && item.status === "SCHEDULED" ? item : null;
              return (
                <View key={`${item.kind}-${item.id}`} className="gap-2">
                <Pressable
                  accessibilityRole={onPress ? "button" : "text"}
                  accessibilityLabel={`${time(item.startsAt, tz)} to ${time(item.endsAt, tz)}, ${scheduleTitle(item)}. ${scheduleSubtitle(item)}`}
                  onPress={onPress}
                  disabled={!onPress}
                  style={item.kind === "class" ? { backgroundColor: withAlpha(item.color, 0.14) } : undefined}
                  className={`flex-row items-center gap-3 rounded-2xl p-3.5 ${item.kind === "shift" ? "border border-dashed border-zinc-300" : item.kind === "pt" ? "bg-violet-100 active:opacity-80" : "active:opacity-80"}`}
                >
                  {item.kind === "class" ? (
                    <IconSquare icon="people" background={item.color} size={40} />
                  ) : item.kind === "pt" ? (
                    <IconSquare icon="person" topic="followUps" size={40} />
                  ) : (
                    <IconSquare icon="time" topic="neutral" size={40} />
                  )}
                  <View className="flex-1 gap-0.5">
                    <Text className="text-base font-bold text-zinc-900">{scheduleTitle(item)}</Text>
                    <Text className="text-sm text-zinc-700">{scheduleSubtitle(item)}</Text>
                  </View>
                  <View className="items-end">
                    <Text className="text-base font-bold text-zinc-900">{time(item.startsAt, tz)}</Text>
                    <Text className="text-xs text-zinc-600">{time(item.endsAt, tz)}</Text>
                  </View>
                  {pt && item.kind === "pt" && item.status !== "SCHEDULED" ? <StatusChip label={pt.label} tone={pt.tone} /> : null}
                  {onPress ? <Ionicons name="chevron-forward" size={18} color="#71717a" /> : null}
                </Pressable>
                {live ? <JoinLiveButton link={{ kind: live.kind, sessionId: live.id }} mode={live.deliveryMode} startsAt={live.startsAt} endsAt={live.endsAt} timeZone={tz} label={live.kind === "class" ? "Host the online class" : "Join the online session"} /> : null}
                </View>
              );
            })}
          </View>
        ))
      )}
    </Screen>
  );
}
