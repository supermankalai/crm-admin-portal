import { useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/components/text";
import Ionicons from "@expo/vector-icons/Ionicons";
import { IconSquare } from "@/components/blocks";
import { Card, Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dayLabel, time } from "@/lib/format";
import { useHomeSummary, useMembership } from "@/lib/member-queries";
import { TOPICS, withAlpha, type Topic } from "@/lib/palette";
import { Avatar } from "./avatar";
import { ProfileSheet } from "./profile-sheet";

/**
 * Who you are (photo or avatar, with a + to change it), your plan, days left, visits this month,
 * your next class, and Renew.
 */
export function MemberCard({ onRenew }: { onRenew: () => void }) {
  const { gym } = useSession();
  const { brand, onBrand, brandText } = useBrand();
  const tz = gym?.timezone ?? "UTC";
  const summary = useHomeSummary();
  // Name, number, photo and gender from the membership query: cached for offline, no 30-second polling (that's for the live card).
  const card = useMembership();
  const me = card.data?.member;
  const s = summary.data;
  const [editing, setEditing] = useState(false);

  return (
    <Card lifted className="gap-4 rounded-[20px]">
      <View className="flex-row items-center gap-4">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={me?.photoUrl ? "Change profile photo" : "Add a profile photo"}
          onPress={() => setEditing(true)}
          disabled={!me}
          hitSlop={6}
        >
          <View className="rounded-full border-2 border-white" style={{ shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 3 }}>
            <Avatar photoUrl={me?.photoUrl ?? null} gender={me?.gender ?? null} size={68} />
          </View>
          <View style={{ backgroundColor: brand }} className="absolute -bottom-0.5 -right-0.5 h-7 w-7 items-center justify-center rounded-full border-2 border-white">
            <Ionicons name={me?.photoUrl ? "camera" : "add"} size={me?.photoUrl ? 13 : 16} color={onBrand} />
          </View>
        </Pressable>
        <View className="flex-1 gap-0.5">
          <Text numberOfLines={1} className="text-xl font-bold text-zinc-900">
            {me?.name ?? " "}
          </Text>
          {me ? <Text className="text-sm text-zinc-500">{me.memberNumber}</Text> : null}
          {s?.planName ? (
            <View style={{ backgroundColor: withAlpha(brand, 0.12) }} className="mt-1 self-start rounded-full px-2.5 py-0.5">
              <Text style={{ color: brandText }} className="text-xs font-bold">
                {s.planName}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {summary.isPending ? (
        <View className="gap-2">
          <Skeleton className="h-7 w-1/2" />
          <Skeleton className="h-5 w-2/3" />
        </View>
      ) : !s ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Couldn't load your plan. Try again" onPress={() => summary.refetch()} className="min-h-11 justify-center">
          <Text className="text-base text-red-700">{errorMessage(summary.error)} Tap to try again.</Text>
        </Pressable>
      ) : (
        <View className="gap-3">
          <View className="flex-row gap-3">
            <View style={{ backgroundColor: TOPICS[planTopic(s.state, s.daysLeft)].tint }} className="flex-1 gap-1 rounded-2xl p-3">
              <Text className="text-[22px] font-bold leading-7 text-zinc-900">
                {s.state === "frozen" ? "Frozen" : s.state === "none" ? "No active plan" : `${s.daysLeft} ${s.daysLeft === 1 ? "day" : "days"} left`}
              </Text>
              <Text className="text-[13px] font-medium text-zinc-700">Your plan</Text>
            </View>
            <View style={{ backgroundColor: TOPICS.visits.tint }} className="flex-1 gap-1 rounded-2xl p-3">
              <Text className="text-base font-bold text-zinc-900">{`${s.visitsThisMonth} ${s.visitsThisMonth === 1 ? "visit" : "visits"} this month`}</Text>
              <Text className="text-[13px] font-medium text-zinc-700">Check-ins</Text>
            </View>
          </View>
          {s.nextClass ? (
            <View className="flex-row items-center gap-2.5">
              <IconSquare icon="calendar" topic="members" size={28} />
              <Text className="flex-1 text-sm text-zinc-700">{`Next class: ${s.nextClass.name}, ${dayLabel(s.nextClass.startsAt, tz)} at ${time(s.nextClass.startsAt, tz)}`}</Text>
            </View>
          ) : null}
        </View>
      )}

      <Pressable accessibilityRole="button" accessibilityLabel="Renew plan" onPress={onRenew} style={{ backgroundColor: brand }} className="min-h-[50px] flex-row items-center justify-center gap-2 rounded-[14px] px-4 active:opacity-80">
        <Ionicons name="refresh-outline" size={18} color={onBrand} />
        <Text style={{ color: onBrand }} className="text-base font-bold">
          Renew plan
        </Text>
      </Pressable>

      <ProfileSheet open={editing} gender={me?.gender ?? null} onClose={() => setEditing(false)} />
    </Card>
  );
}

/** Plan tile colour: amber when a week or less is left, sky when frozen, grey with no plan. */
function planTopic(state: string, daysLeft: number | null): Topic {
  if (state === "none") return "neutral";
  if (state === "frozen") return "checkins";
  return daysLeft !== null && daysLeft <= 7 ? "expiring" : "members";
}
