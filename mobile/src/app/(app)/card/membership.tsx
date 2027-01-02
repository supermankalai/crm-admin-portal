import { useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import { openInMore } from "@/nav/more-links";
import Ionicons from "@expo/vector-icons/Ionicons";
import { IconSquare, SectionHeading } from "@/components/blocks";
import { RenewSheet } from "@/components/home/renew-sheet";
import { MEMBERSHIP_STATE, StatusChip } from "@/components/status-chip";
import { Banner, Button, Card, EmptyState, FormError, Skeleton } from "@/components/ui";
import { date } from "@/lib/format";
import { errorMessage } from "@/lib/errors";
import { useMembership } from "@/lib/member-queries";
import { useTheme } from "@/lib/theme";
import type { ResponseOf } from "@fitcrm/shared/api/contract";

type MembershipView = NonNullable<ResponseOf<"memberMembership">["current"]>;

const PLAN_TYPE = {
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  YEARLY: "Yearly",
  CLASS_PACK: "Class pack",
} as const;

/** An icon and a line of text; `strong` for the line that matters most (ink rather than muted). */
function Fact({ icon, text, strong = false }: { icon: keyof typeof Ionicons.glyphMap; text: string; strong?: boolean }) {
  const t = useTheme();
  return (
    <View className="flex-row items-center gap-2">
      <Ionicons name={icon} size={16} color={strong ? t.ink : t.muted} />
      <Text className={`flex-1 text-base ${strong ? "text-ink" : "text-muted"}`}>{text}</Text>
    </View>
  );
}

function MembershipCard({ m, emphasise }: { m: MembershipView; emphasise?: boolean }) {
  const state = MEMBERSHIP_STATE[m.state];
  const running = m.state === "active" || m.state === "frozen";
  const soon = running && m.daysRemaining <= 7;
  return (
    <Card className="gap-3">
      <View className="flex-row items-start gap-3">
        <IconSquare icon="card-outline" size={emphasise ? 44 : 36} />
        <View className="flex-1">
          <Text className={`${emphasise ? "text-xl font-extrabold" : "text-base font-bold"} text-ink`}>{m.planName}</Text>
          <Text className="text-sm text-muted">{PLAN_TYPE[m.planType]}</Text>
        </View>
        <StatusChip label={state.label} tone={state.tone} />
      </View>
      {running ? <StatusChip label={`${m.daysRemaining} days left`} tone={soon ? "amber" : "zinc"} /> : null}
      <Fact icon="calendar-outline" text={`${date(m.startDate)} – ${date(m.endDate)}`} />
      {m.classCreditsRemaining !== null ? <Fact icon="people-outline" text={`Classes left: ${m.classCreditsRemaining}`} strong /> : null}
      {m.bonusDays > 0 ? <Fact icon="gift-outline" text={`Includes ${m.bonusDays} extra ${m.bonusDays === 1 ? "day" : "days"}`} /> : null}
      {m.frozen ? (
        <View className="rounded-2xl bg-subtle p-3">
          <Fact icon="snow-outline" strong text={`${m.state === "frozen" ? "Frozen" : "Freeze planned"}: ${date(m.frozen.from)} – ${date(m.frozen.to)}`} />
        </View>
      ) : null}
    </Card>
  );
}

/** Plan, status, dates, freeze, class credits and renewal reminder. */
export default function MembershipScreen() {
  const router = useRouter();
  const q = useMembership();
  const d = q.data;
  const [renewing, setRenewing] = useState(false);
  const t = useTheme();
  return (
    <>
      <ScrollView className="flex-1 bg-page" contentContainerClassName="pb-10" refreshControl={<RefreshControl tintColor={t.muted} refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        <View className="gap-4 px-4 pt-4">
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
                <Banner tone="warning" icon="alarm-outline" inline>
                  {d.renewal.message}
                </Banner>
              ) : null}
              {d.current ? (
                <MembershipCard m={d.current} emphasise />
              ) : (
                <EmptyState icon="card-outline" title="No active membership" description="Join a plan in the app or at the front desk." />
              )}
              <Button label={d.current ? "Renew plan" : "Join a plan"} variant={d.renewal || !d.current ? "primary" : "secondary"} icon="refresh-outline" onPress={() => setRenewing(true)} />
              {d.current ? <Button label="Freeze my plan" variant="secondary" icon="snow-outline" onPress={() => openInMore(router, "/more/freeze")} /> : null}
              {d.upcoming.length ? <SectionHeading title="Coming up" /> : null}
              {d.upcoming.map((m) => (
                <MembershipCard key={m.id} m={m} />
              ))}
              <Card className="gap-2">
                <SectionHeading title="Class booking rules" />
                <Text className="text-base text-muted">Book up to {d.rules.bookingDaysAhead} days ahead.</Text>
                <Text className="text-base text-muted">
                  Cancel a booked class up to {d.rules.cancelHoursBefore} hour
                  {d.rules.cancelHoursBefore === 1 ? "" : "s"} before it starts. You can leave a waitlist any time.
                </Text>
              </Card>
              {d.past.length ? <SectionHeading title="History" /> : null}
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
