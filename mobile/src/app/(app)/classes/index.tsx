import { useMemo, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import { BandPill, BandText } from "@/components/band-header";
import { Section } from "@/components/blocks";
import { Screen } from "@/components/screen";
import { StatusChip } from "@/components/status-chip";
import { Card, EmptyState, FormError, Skeleton } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dayLabel, localDay, time } from "@/lib/format";
import { useMemberClasses } from "@/lib/member-queries";
import { classBadge, spotsText, type MemberClass } from "@/lib/classes";
import { bookingText } from "@/lib/staff";
import { useStaffClasses, type StaffClass } from "@/lib/staff-queries";

function groupByDay<T extends { startsAt: string }>(items: T[], tz: string) {
  const groups = new Map<string, T[]>();
  for (const c of items) {
    const key = localDay(c.startsAt, tz);
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return [...groups.entries()];
}

/** One class in a day's list: the time on the left, the class colour as a dot beside its name. */
function ClassRow({ a11y, onPress, at, minutes, color, name, cancelled, detail, chip }: { a11y: string; onPress: () => void; at: string; minutes?: number; color: string; name: string; cancelled: boolean; detail: string[]; chip?: ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} className="min-h-16 flex-row items-start gap-3 px-4 py-3.5 active:bg-subtle">
      <View className="w-[68px]">
        <Text className="text-[15px] font-bold tabular-nums text-ink">{at}</Text>
        {minutes ? <Text className="text-xs text-muted">{minutes} min</Text> : null}
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <View className="flex-row items-center gap-2">
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
          <Text numberOfLines={1} className={`shrink text-base font-semibold text-ink ${cancelled ? "line-through" : ""}`}>
            {name}
          </Text>
        </View>
        {detail.map((d) => (
          <Text key={d} numberOfLines={1} className="text-sm text-muted">
            {d}
          </Text>
        ))}
        {chip ? <View className="mt-1">{chip}</View> : null}
      </View>
    </Pressable>
  );
}

function MemberClasses() {
  const router = useRouter();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useMemberClasses();

  const days = useMemo(() => groupByDay<MemberClass>(q.data?.classes ?? [], tz), [q.data, tz]);

  return (
    <Screen
      title="Classes"
      onRefresh={() => q.refetch()}
      hero={
        q.data ? (
          <BandText faint className="text-sm">
            Book up to {q.data.rules.bookingDaysAhead} days ahead · cancel until {q.data.rules.cancelHoursBefore}h before
          </BandText>
        ) : undefined
      }
    >
      {q.isPending ? (
        [0, 1, 2].map((i) => (
          <Card key={i} className="gap-2">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-6 w-2/3" />
          </Card>
        ))
      ) : q.error && !q.data ? (
        <FormError message={errorMessage(q.error)} />
      ) : days.length === 0 ? (
        <EmptyState icon="calendar-outline" title="No classes scheduled" description="Check back soon — new classes appear here as the gym schedules them." />
      ) : (
        days.map(([day, classes]) => (
          <Section key={day} title={dayLabel(classes[0].startsAt, tz)}>
            {classes.map((c) => {
              const badge = classBadge(c);
              return (
                <ClassRow
                  key={c.id}
                  a11y={`${c.className}, ${time(c.startsAt, tz)}, with ${c.trainer}. ${badge?.label ?? spotsText(c)}`}
                  onPress={() => router.push({ pathname: "/classes/[sessionId]", params: { sessionId: c.id } })}
                  at={time(c.startsAt, tz)}
                  minutes={Math.round((new Date(c.endsAt).getTime() - new Date(c.startsAt).getTime()) / 60000)}
                  color={c.classColor}
                  name={c.className}
                  cancelled={c.status === "CANCELLED"}
                  detail={[`${c.trainer} · ${c.room}`, ...(badge ? [] : [spotsText(c)])]}
                  chip={badge ? <StatusChip label={badge.label} tone={badge.tone} /> : undefined}
                />
              );
            })}
          </Section>
        ))
      )}
    </Screen>
  );
}

/** Staff: this week's classes with booking numbers (trainers see their own). */
function StaffClasses() {
  const router = useRouter();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useStaffClasses();
  const days = useMemo(() => groupByDay<StaffClass>(q.data?.classes ?? [], tz), [q.data, tz]);

  return (
    <Screen title="Classes" onRefresh={() => q.refetch()} hero={<BandPill>{gym?.role === "TRAINER" ? "Your classes for the next 7 days" : "Next 7 days"}</BandPill>}>
      {q.isPending ? (
        [0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full rounded-[22px]" />)
      ) : q.error && !q.data ? (
        <FormError message={errorMessage(q.error)} />
      ) : days.length === 0 ? (
        <EmptyState icon="calendar-outline" title="No classes this week" description="Classes scheduled in the web portal appear here." />
      ) : (
        days.map(([day, classes]) => (
          <Section key={day} title={dayLabel(classes[0].startsAt, tz)}>
            {classes.map((c) => {
              const full = c.booked >= c.capacity;
              return (
                <ClassRow
                  key={c.id}
                  a11y={`${c.className}, ${time(c.startsAt, tz)}, with ${c.trainer}. ${bookingText(c)}${c.status === "CANCELLED" ? ", cancelled" : full ? ", full" : ""}`}
                  onPress={() => router.push({ pathname: "/classes/[sessionId]", params: { sessionId: c.id } })}
                  at={time(c.startsAt, tz)}
                  color={c.classColor}
                  name={c.className}
                  cancelled={c.status === "CANCELLED"}
                  detail={[`${c.trainer} · ${c.room}`, bookingText(c)]}
                  chip={c.status === "CANCELLED" ? <StatusChip label="Cancelled" tone="zinc" /> : full ? <StatusChip label="Full" tone="amber" /> : undefined}
                />
              );
            })}
          </Section>
        ))
      )}
    </Screen>
  );
}

/** Members browse and book; staff see the overview with booking numbers. */
export default function ClassesTab() {
  const { gym } = useSession();
  return gym?.role === "MEMBER" ? <MemberClasses /> : <StaffClasses />;
}
