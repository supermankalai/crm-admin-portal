import { useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import Ionicons from "@expo/vector-icons/Ionicons";
import { BandTail, OVERLAP } from "@/components/band-header";
import { IconSquare, SectionHeading } from "@/components/blocks";
import { RenewSheet } from "@/components/home/renew-sheet";
import { MEMBERSHIP_STATE, StatusChip } from "@/components/status-chip";
import { Banner, Button, Card, EmptyState, FormError, Skeleton } from "@/components/ui";
import { date } from "@/lib/format";
import { errorMessage } from "@/lib/errors";
import { useMembership } from "@/lib/member-queries";
import { TOPICS } from "@/lib/palette";
import type { ResponseOf } from "@fitcrm/shared/api/contract";

type MembershipView = NonNullable<ResponseOf<"memberMembership">["current"]>;

const PLAN_TYPE = {
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  YEARLY: "Yearly",
  CLASS_PACK: "Class pack",
} as const;

/** `color` tints the icon; words stay dark (`ink` for a darker shade of the same colour). */
function Fact({ icon, text, color, ink }: { icon: keyof typeof Ionicons.glyphMap; text: string; color?: string; ink?: string }) {
  return (
    <View className="flex-row items-center gap-2">
      <Ionicons name={icon} size={16} color={color ?? "#71717a"} />
      <Text style={ink ? { color: ink } : undefined} className="flex-1 text-base text-zinc-700">
        {text}
      </Text>
    </View>
  );
}

function MembershipCard({ m, emphasise }: { m: MembershipView; emphasise?: boolean }) {
  const state = MEMBERSHIP_STATE[m.state];
  const running = m.state === "active" || m.state === "frozen";
  const soon = running && m.daysRemaining <= 7;
  const days = soon ? TOPICS.expiring : TOPICS.members;
  return (
    <Card className="gap-3" lifted={emphasise}>
      <View className="flex-row items-start gap-3">
        <IconSquare icon="card" topic={emphasise ? "members" : "neutral"} size={emphasise ? 44 : 36} />
        <View className="flex-1">
          <Text className={`${emphasise ? "text-xl" : "text-base"} font-bold text-zinc-900`}>{m.planName}</Text>
          <Text className="text-sm text-zinc-500">{PLAN_TYPE[m.planType]}</Text>
        </View>
        <StatusChip label={state.label} tone={state.tone} />
      </View>
      {running ? (
        <View style={{ backgroundColor: days.tint }} className="flex-row items-baseline gap-1.5 self-start rounded-xl px-3 py-2">
          <Text style={{ color: days.ink }} className="text-[13px] font-bold">
            {m.daysRemaining} days left
          </Text>
        </View>
      ) : null}
      <Fact icon="calendar-outline" text={`${date(m.startDate)} – ${date(m.endDate)}`} />
      {m.classCreditsRemaining !== null ? <Fact icon="people-outline" text={`Classes left: ${m.classCreditsRemaining}`} color={TOPICS.checkins.solid} /> : null}
      {m.frozen ? (
        <View style={{ backgroundColor: TOPICS.checkins.tint }} className="rounded-xl p-3">
          <Fact icon="snow-outline" color={TOPICS.checkins.solid} ink={TOPICS.checkins.ink} text={`${m.state === "frozen" ? "Frozen" : "Freeze planned"}: ${date(m.frozen.from)} – ${date(m.frozen.to)}`} />
        </View>
      ) : null}
    </Card>
  );
}

/** Plan, status, dates, freeze, class credits and renewal reminder. */
export default function MembershipScreen() {
  const q = useMembership();
  const d = q.data;
  const [renewing, setRenewing] = useState(false);
  const overlap = !!d?.current && !d.renewal;
  return (
    <>
      <ScrollView className="flex-1 bg-zinc-100" contentContainerClassName="pb-10" refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        <BandTail overlap={overlap} />
        <View className="gap-4 px-4" style={overlap ? { marginTop: -OVERLAP } : { paddingTop: 16 }}>
          {q.isPending ? (
            <Card className="gap-2">
              <Skeleton className="h-6 w-1/2" />
              <Skeleton />
              <Skeleton className="h-5 w-2/3" />
            </Card>
          ) : q.error && !d ? (
            <FormError message={errorMessage(q.error)} />
          ) : d ? (
            <>
              {d.renewal ? (
                <View className="overflow-hidden rounded-2xl">
                  <Banner tone="warning" icon="alarm-outline">
                    {d.renewal.message}
                  </Banner>
                </View>
              ) : null}
              {d.current ? (
                <MembershipCard m={d.current} emphasise />
              ) : (
                <EmptyState icon="card-outline" title="No active membership" description="Join a plan in the app or at the front desk." />
              )}
              <Button label={d.current ? "Renew plan" : "Join a plan"} variant={d.renewal || !d.current ? "primary" : "secondary"} icon="refresh-outline" onPress={() => setRenewing(true)} />
              {d.upcoming.length ? <SectionHeading icon="calendar" topic="checkins" title="Coming up" /> : null}
              {d.upcoming.map((m) => (
                <MembershipCard key={m.id} m={m} />
              ))}
              <Card className="gap-2">
                <SectionHeading icon="information-circle" topic="visits" title="Class booking rules" />
                <Text className="text-base text-zinc-700">Book up to {d.rules.bookingDaysAhead} days ahead.</Text>
                <Text className="text-base text-zinc-700">
                  Cancel a booked class up to {d.rules.cancelHoursBefore} hour
                  {d.rules.cancelHoursBefore === 1 ? "" : "s"} before it starts. You can leave a waitlist any time.
                </Text>
              </Card>
              {d.past.length ? <SectionHeading icon="time" title="History" /> : null}
              {d.past.map((m) => (
                <MembershipCard key={m.id} m={m} />
              ))}
            </>
          ) : null}
        </View>
      </ScrollView>
      <RenewSheet open={renewing} hasPlan={!!d?.current} onClose={() => setRenewing(false)} />
    </>
  );
}
