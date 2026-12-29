import { useMemo } from "react";
import { Alert, Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { BandPill } from "@/components/band-header";
import { Section } from "@/components/blocks";
import { useRaisedStyle, Well } from "@/components/neu";
import { Screen } from "@/components/screen";
import { StatusChip } from "@/components/status-chip";
import { Button, EmptyState, FormError, Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useNow } from "@/hooks/use-now";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { hasStarted, PT_STATUS, scheduleSubtitle, scheduleTitle, upNext, upNextWhen } from "@/lib/fitness";
import { JoinLiveButton } from "@/components/live-join";
import { useTrainerSchedule, useUpdateSession, type ScheduleItem } from "@/lib/fitness-queries";
import { dayLabel, localDay, time } from "@/lib/format";
import { useTheme } from "@/lib/theme";

/** The trainer's next 7 days: classes they teach, personal training sessions and shifts. */
export default function ScheduleTab() {
  const router = useRouter();
  const online = useOnline();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useTrainerSchedule();
  const update = useUpdateSession();
  const t = useTheme();

  const days = useMemo(() => {
    const groups = new Map<string, ScheduleItem[]>();
    for (const item of q.data?.items ?? []) {
      const key = localDay(item.startsAt, tz);
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    return [...groups.entries()];
  }, [q.data, tz]);
  const now = useNow();
  const next = upNext(q.data?.items ?? [], now);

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
    <Screen title="Schedule" neu onRefresh={() => q.refetch()} hero={<BandPill>Next 7 days</BandPill>}>
      <FormError message={update.error ? errorMessage(update.error) : null} />
      {q.isPending ? (
        [0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full" />)
      ) : q.error && !q.data ? (
        <FormError message={errorMessage(q.error)} />
      ) : days.length === 0 ? (
        <EmptyState icon="calendar-outline" title="Nothing scheduled this week" description="Your classes, PT sessions and shifts for the next 7 days appear here." />
      ) : (
        [
          next ? (
            <UpNext
              key="up-next"
              item={next}
              now={now}
              tz={tz}
              onOpen={() => (next.kind === "class" ? router.push({ pathname: "/classes/[sessionId]", params: { sessionId: next.id } }) : router.push({ pathname: "/clients/[memberId]", params: { memberId: next.member.id } }))}
            />
          ) : null,
          ...days.map(([day, items]) => (
          <Section key={day} title={dayLabel(items[0].startsAt, tz)}>
            {items.map((item) => {
              const pt = item.kind === "pt" ? PT_STATUS[item.status as keyof typeof PT_STATUS] : null;
              const onPress =
                item.kind === "class" ? () => router.push({ pathname: "/classes/[sessionId]", params: { sessionId: item.id } }) : item.kind === "pt" ? () => openPt(item) : undefined;
              const live = item.kind !== "shift" && item.status === "SCHEDULED" ? item : null;
              return (
                <View key={`${item.kind}-${item.id}`}>
                  <Pressable
                    accessibilityRole={onPress ? "button" : "text"}
                    accessibilityLabel={`${time(item.startsAt, tz)} to ${time(item.endsAt, tz)}, ${scheduleTitle(item)}. ${scheduleSubtitle(item)}`}
                    onPress={onPress}
                    disabled={!onPress}
                    className={`min-h-16 flex-row items-start gap-3 px-4 py-3.5 ${onPress ? "active:bg-subtle" : ""}`}
                  >
                    <View className="w-[68px]">
                      <Text className="text-[15px] font-bold tabular-nums text-ink">{time(item.startsAt, tz)}</Text>
                      <Text className="text-xs tabular-nums text-muted">{time(item.endsAt, tz)}</Text>
                    </View>
                    <View className="min-w-0 flex-1 gap-0.5">
                      <View className="flex-row items-center gap-2">
                        {item.kind === "class" ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: item.color }} /> : <Ionicons name={item.kind === "pt" ? "person-outline" : "time-outline"} size={14} color={t.muted} />}
                        <Text numberOfLines={1} className={`shrink text-base font-semibold ${item.kind === "shift" ? "text-muted" : "text-ink"}`}>
                          {scheduleTitle(item)}
                        </Text>
                      </View>
                      <Text numberOfLines={2} className="text-sm text-muted">
                        {scheduleSubtitle(item)}
                      </Text>
                      {pt && item.kind === "pt" && item.status !== "SCHEDULED" ? (
                        <View className="mt-1">
                          <StatusChip label={pt.label} tone={pt.tone} />
                        </View>
                      ) : null}
                    </View>
                    {onPress ? <Ionicons name="chevron-forward" size={18} color={t.muted} style={{ marginTop: 2 }} /> : null}
                  </Pressable>
                  {live ? (
                    <View className="px-4 pb-3.5">
                      <JoinLiveButton link={{ kind: live.kind, sessionId: live.id }} mode={live.deliveryMode} startsAt={live.startsAt} endsAt={live.endsAt} timeZone={tz} label={live.kind === "class" ? "Host the online class" : "Join the online session"} />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </Section>
          )),
        ]
      )}
    </Screen>
  );
}

/** The next class or PT session, raised at the top: when it starts, bookings for a class, and a way in. */
function UpNext({ item, now, tz, onOpen }: { item: NonNullable<ReturnType<typeof upNext>>; now: number; tz: string; onOpen: () => void }) {
  const raised = useRaisedStyle();
  const { mark } = useBrand();
  const when = upNextWhen(item, now, tz);
  const title = item.kind === "class" ? item.title : `PT with ${item.member.name}`;
  const booked = item.kind === "class" ? `${item.booked} of ${item.capacity} booked` : null;
  const detail = booked ?? (item.kind === "pt" ? item.focus : null);
  const share = item.kind === "class" ? Math.min(100, Math.round((item.booked / Math.max(1, item.capacity)) * 100)) : 0;
  return (
    <View testID="up-next" className="gap-4 rounded-[26px] p-5" style={raised}>
      <View accessible accessibilityLabel={`Up next: ${[title, when, detail].filter(Boolean).join(", ")}`} className="gap-1">
        <Text className="text-sm font-semibold text-muted">Up next</Text>
        <Text numberOfLines={2} className="text-[26px] font-extrabold leading-[32px] text-ink">
          {title}
        </Text>
        <Text className="text-[15px] font-semibold tabular-nums" style={{ color: mark }}>
          {when}
        </Text>
      </View>
      {booked ? (
        <View className="gap-2">
          <Well className="h-2 overflow-hidden rounded-full">
            <View style={{ width: `${share}%`, backgroundColor: mark }} className="h-full rounded-full" />
          </Well>
          <Text className="text-[13px] tabular-nums text-muted">{booked}</Text>
        </View>
      ) : null}
      <Button label={item.kind === "class" ? "Open class and attendance" : "Open client"} onPress={onOpen} />
    </View>
  );
}
