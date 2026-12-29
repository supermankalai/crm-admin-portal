import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { diffDays } from "@fitcrm/shared/domain/dates";
import { CountUp, PressScale } from "@/components/motion";
import { useRaisedStyle, useWellStyle, Well } from "@/components/neu";
import { Text } from "@/components/text";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { date, dayLabel, time } from "@/lib/format";
import { useCancelFreezeRequest, useHomeSummary, useMembership } from "@/lib/member-queries";
import { useTheme } from "@/lib/theme";

/**
 * The plan on Home, raised from the page: "My membership" with the plan's state in a pressed-in
 * chip, the plan and when it ends with days left in the gym colour beside it, a pressed-in bar,
 * visits and the next class, then Membership details and Renew side by side.
 */
export function MemberCard({ onRenew }: { onRenew: () => void }) {
  const router = useRouter();
  const { gym } = useSession();
  const t = useTheme();
  const { fill, onFill, mark, accent } = useBrand();
  const raised = useRaisedStyle();
  const button = useRaisedStyle("small");
  const well = useWellStyle();
  const tz = gym?.timezone ?? "UTC";
  const summary = useHomeSummary();
  const cancelFreeze = useCancelFreezeRequest();
  // Name and number from the membership query: cached for offline, no 30-second polling (that's for the live card).
  const membership = useMembership();
  const me = membership.data?.member;
  const current = membership.data?.current;
  const s = summary.data;
  const days = s?.state === "active" && s.daysLeft !== null ? s.daysLeft : null;
  const total = current ? diffDays(current.startDate, current.endDate) + 1 : null;
  const share = days !== null && total ? Math.max(0, Math.min(1, days / total)) : null;
  // A freeze waiting for the gym (absent from servers before guest passes and freeze requests).
  const asked = s?.freezeRequest ?? null;
  const state = !s ? null : asked ? { label: "Freeze requested", colour: t.warn } : s.state === "active" ? { label: "Active", colour: t.good } : s.state === "frozen" ? { label: "Frozen", colour: t.warn } : { label: "No plan", colour: t.muted };
  const ends = current ? (current.state === "frozen" && current.frozen ? `Frozen until ${date(current.frozen.to)}` : `Ends ${date(current.endDate)}`) : null;

  return (
    <View testID="plan-card" className="gap-4 rounded-[26px] p-5" style={raised}>
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-sm font-semibold text-muted">My membership</Text>
        {state && s?.state !== "none" ? (
          <View testID="plan-state" style={well} className="flex-row items-center gap-1.5 rounded-full px-3 py-1.5">
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: state.colour }} />
            <Text style={{ color: state.colour }} className="text-xs font-bold">
              {state.label}
            </Text>
          </View>
        ) : null}
      </View>

      {summary.isPending ? (
        <View className="gap-2">
          <Well className="h-8 w-36 rounded-xl" />
          <Well className="h-2.5 w-full rounded-full" />
        </View>
      ) : !s ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Couldn't load your plan. Try again" onPress={() => summary.refetch()} className="min-h-11 justify-center">
          <Text className="text-base font-medium text-ink">{errorMessage(summary.error)} Tap to try again.</Text>
        </Pressable>
      ) : (
        <>
          <View className="flex-row items-end justify-between gap-3">
            <View className="min-w-0 flex-1 gap-1">
              <Text numberOfLines={1} className="text-[26px] font-extrabold leading-[32px] tracking-[-0.5px] text-ink">
                {s.state === "none" ? "No active plan" : (s.planName ?? "Your plan")}
              </Text>
              <View className="flex-row flex-wrap items-center gap-x-1.5">
                {ends ? <Text className="text-[13px] tabular-nums text-muted">{ends}</Text> : null}
                {ends && me ? <Text className="text-[13px] text-muted">·</Text> : null}
                {me ? <Text className="text-[13px] tabular-nums text-muted">{me.memberNumber}</Text> : null}
              </View>
            </View>
            {days !== null ? (
              <View accessible accessibilityLabel={`${days} ${days === 1 ? "day" : "days"} left`} className="items-end">
                <CountUp value={days} format={(n) => String(Math.round(n))} playKey="home-days" style={{ color: accent }} className="text-[34px] font-extrabold leading-[38px] tabular-nums" />
                <Text className="text-xs text-muted">{days === 1 ? "day left" : "days left"}</Text>
              </View>
            ) : null}
          </View>
          {share !== null ? (
            <Well className="h-2.5 overflow-hidden rounded-full">
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: `${Math.round(share * 100)}%`, backgroundColor: mark }} className="h-full rounded-full" />
            </Well>
          ) : null}
          <View className="gap-0.5">
            <Text className="text-[13px] font-semibold text-ink">{`${s.visitsThisMonth} ${s.visitsThisMonth === 1 ? "visit" : "visits"} this month`}</Text>
            {s.nextClass ? <Text className="text-[13px] text-muted">{`Next class: ${s.nextClass.name}, ${dayLabel(s.nextClass.startsAt, tz)} at ${time(s.nextClass.startsAt, tz)}`}</Text> : null}
          </View>
          {asked ? (
            <View testID="freeze-asked" style={well} className="gap-2 rounded-2xl p-3">
              <Text className="text-[13px] text-ink">{`You asked to freeze for ${asked.days} ${asked.days === 1 ? "day" : "days"} from ${date(asked.startDate)}. Waiting for the gym; if approved, your plan ends ${date(asked.newEndDate)}.`}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel freeze request"
                disabled={cancelFreeze.isPending}
                onPress={() => cancelFreeze.mutate(asked.id)}
                className="min-h-11 flex-row items-center gap-1.5 self-start"
              >
                <Ionicons name="close-circle-outline" size={18} color={t.muted} />
                <Text className="text-[13px] font-bold text-ink">{cancelFreeze.isPending ? "Cancelling…" : "Cancel request"}</Text>
              </Pressable>
              {cancelFreeze.error ? <Text className="text-[13px] text-bad">{errorMessage(cancelFreeze.error)}</Text> : null}
            </View>
          ) : null}
        </>
      )}

      <View className="flex-row gap-3">
        <PressScale accessibilityRole="button" accessibilityLabel="Membership details" onPress={() => router.push("/card/membership")} style={button} className="min-h-12 flex-1 flex-row items-center justify-center gap-2 rounded-2xl px-3">
          <Ionicons name="card-outline" size={18} color={t.ink} />
          <Text numberOfLines={1} className="shrink text-sm font-bold text-ink">
            Plan details
          </Text>
        </PressScale>
        <PressScale accessibilityRole="button" accessibilityLabel="Renew plan" onPress={onRenew} style={{ backgroundColor: fill }} className="min-h-12 flex-1 flex-row items-center justify-center gap-2 rounded-2xl px-3">
          <Ionicons name="refresh-outline" size={18} color={onFill} />
          <Text style={{ color: onFill }} className="text-sm font-extrabold">
            Renew
          </Text>
        </PressScale>
      </View>
    </View>
  );
}
