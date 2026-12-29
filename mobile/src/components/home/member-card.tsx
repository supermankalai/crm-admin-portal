import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { diffDays } from "@fitcrm/shared/domain/dates";
import { CountUp, PressScale } from "@/components/motion";
import { useRaisedStyle, Well } from "@/components/neu";
import { Text } from "@/components/text";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dayLabel, time } from "@/lib/format";
import { useHomeSummary, useMembership } from "@/lib/member-queries";

/**
 * The plan on Home, raised from the page: the plan, who it belongs to, days left (counting up the
 * first time in a session) over a pressed-in bar, visits this month, the next class, and Renew in
 * the gym colour.
 */
export function MemberCard({ onRenew }: { onRenew: () => void }) {
  const { gym } = useSession();
  const { fill, onFill, mark } = useBrand();
  const raised = useRaisedStyle();
  const tz = gym?.timezone ?? "UTC";
  const summary = useHomeSummary();
  // Name and number from the membership query: cached for offline, no 30-second polling (that's for the live card).
  const membership = useMembership();
  const me = membership.data?.member;
  const current = membership.data?.current;
  const s = summary.data;
  const days = s?.state === "active" && s.daysLeft !== null ? s.daysLeft : null;
  const total = current ? diffDays(current.startDate, current.endDate) + 1 : null;
  const share = days !== null && total ? Math.max(0, Math.min(1, days / total)) : null;

  return (
    <View testID="plan-card" className="gap-4 rounded-[26px] p-5" style={raised}>
      <View className="gap-0.5">
        <Text numberOfLines={1} className="text-[15px] font-bold text-ink">
          {s?.planName ?? "Your plan"}
        </Text>
        {me ? (
          <View className="flex-row flex-wrap items-center gap-x-1.5">
            <Text numberOfLines={1} className="text-[13px] font-medium text-muted">
              {me.name}
            </Text>
            <Text className="text-[13px] text-muted">·</Text>
            <Text className="text-[13px] font-medium tabular-nums text-muted">{me.memberNumber}</Text>
          </View>
        ) : null}
      </View>

      {summary.isPending ? (
        <View className="gap-2">
          <Well className="h-14 w-28 rounded-xl" />
          <Well className="h-4 w-40 rounded-md" />
        </View>
      ) : !s ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Couldn't load your plan. Try again" onPress={() => summary.refetch()} className="min-h-11 justify-center">
          <Text className="text-base font-medium text-ink">{errorMessage(summary.error)} Tap to try again.</Text>
        </Pressable>
      ) : (
        <View className="gap-4">
          {days !== null ? (
            <View accessible accessibilityLabel={`${days} ${days === 1 ? "day" : "days"} left`}>
              <CountUp value={days} format={(n) => String(Math.round(n))} playKey="home-days" className="text-[56px] font-extrabold leading-[60px] tracking-[-1.1px] tabular-nums text-ink" />
              <Text className="text-[15px] font-semibold text-muted">{days === 1 ? "day left" : "days left"}</Text>
            </View>
          ) : (
            <Text className="text-[28px] font-extrabold leading-[34px] text-ink">{s.state === "frozen" ? "Frozen" : "No active plan"}</Text>
          )}
          {share !== null ? (
            <Well className="h-2 overflow-hidden rounded-full">
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: `${Math.round(share * 100)}%`, backgroundColor: mark }} className="h-full rounded-full" />
            </Well>
          ) : null}
          <View className="gap-1">
            <Text className="text-sm font-semibold text-ink">{`${s.visitsThisMonth} ${s.visitsThisMonth === 1 ? "visit" : "visits"} this month`}</Text>
            {s.nextClass ? <Text className="text-sm text-muted">{`Next class: ${s.nextClass.name}, ${dayLabel(s.nextClass.startsAt, tz)} at ${time(s.nextClass.startsAt, tz)}`}</Text> : null}
          </View>
        </View>
      )}

      <PressScale accessibilityRole="button" accessibilityLabel="Renew plan" onPress={onRenew} style={{ backgroundColor: fill }} className="min-h-12 flex-row items-center justify-center gap-2 self-start rounded-full px-5">
        <Ionicons name="refresh-outline" size={18} color={onFill} />
        <Text style={{ color: onFill }} className="text-base font-bold">
          Renew plan
        </Text>
      </PressScale>
    </View>
  );
}
