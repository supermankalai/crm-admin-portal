import { Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { ResponseOf } from "@fitcrm/shared/api/contract";
import { IconSquare } from "@/components/blocks";
import { LIFT } from "@/components/ui";
import { TONES, TOPICS } from "@/lib/palette";

export type FollowUpSummary = NonNullable<ResponseOf<"staffDashboard">["followUps"]>;

/**
 * Today's follow-ups at a glance: how many to call, how many are overdue and how far through the
 * day's list. Counts only; the whole card opens Follow-ups, where the calling happens.
 */
export function FollowUpsCard({ data }: { data: FollowUpSummary }) {
  const router = useRouter();
  const title = data.scope === "mine" ? "My follow-ups today" : "Follow-ups today";
  const label = [title + ": " + (data.toCall ? `${data.toCall} to call` : "nobody to call"), data.overdue ? `${data.overdue} overdue` : null, data.total ? `${data.done} of ${data.total} done` : null].filter(Boolean).join(", ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}. Open follow-ups`}
      onPress={() => router.push("/followups")}
      style={LIFT}
      className="flex-row items-center gap-3.5 rounded-[20px] bg-white p-4 active:opacity-90"
    >
      <IconSquare icon="call" topic="followUps" size={48} />
      <View className="min-w-0 flex-1 gap-1.5">
        <Text className="text-[13px] font-medium text-zinc-600">{title}</Text>
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className={data.toCall ? "text-[22px] font-bold text-zinc-900" : "text-lg font-bold text-zinc-900"}>{data.toCall ? `${data.toCall} to call` : "Nobody to call today"}</Text>
          {data.overdue > 0 ? (
            <View style={{ backgroundColor: TONES.red.bg }} className="flex-row items-center gap-1 rounded-full px-2 py-0.5">
              <Ionicons name="alert-circle" size={13} color={TONES.red.solid} />
              <Text style={{ color: TONES.red.solid }} className="text-xs font-bold">{`${data.overdue} overdue`}</Text>
            </View>
          ) : null}
        </View>
        {data.total > 0 ? (
          <View className="flex-row items-center gap-2.5">
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ backgroundColor: TOPICS.followUps.tint }} className="h-1.5 flex-1 overflow-hidden rounded-full">
              <View style={{ width: `${Math.round((data.done / data.total) * 100)}%`, backgroundColor: TOPICS.followUps.solid }} className="h-full rounded-full" />
            </View>
            <Text className="text-xs font-medium text-zinc-600">{`${data.done} of ${data.total} done`}</Text>
          </View>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={20} color="#71717a" />
    </Pressable>
  );
}
