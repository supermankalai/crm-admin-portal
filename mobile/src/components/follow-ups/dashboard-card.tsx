import { View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { ResponseOf } from "@fitcrm/shared/api/contract";
import { autoSummaryText } from "@fitcrm/shared/domain/follow-ups";
import { IconSquare } from "@/components/blocks";
import { PressScale } from "@/components/motion";
import { StatusChip } from "@/components/status-chip";
import { Well } from "@/components/neu";
import { useCardStyle } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useTheme } from "@/lib/theme";

export type FollowUpSummary = NonNullable<ResponseOf<"staffDashboard">["followUps"]>;

/**
 * Today's follow-ups at a glance: how many to call, how many are overdue and how far through the
 * day's list, and what GymPilot sent on WhatsApp by itself today. Counts only; the whole card
 * opens Follow-ups, where the calling happens.
 */
export function FollowUpsCard({ data }: { data: FollowUpSummary }) {
  const router = useRouter();
  const card = useCardStyle();
  const { mark } = useBrand();
  const t = useTheme();
  const title = data.scope === "mine" ? "My follow-ups today" : "Follow-ups today";
  // Follow-ups part 2; absent from an older server, and hidden on a day with nothing to say.
  const auto = data.autoWhatsApp && (data.autoWhatsApp.sentToday > 0 || data.autoWhatsApp.repliedToday > 0) ? data.autoWhatsApp : null;
  const autoLine = auto ? autoSummaryText(auto.sentToday) : null;
  const autoLabel = auto ? `. ${autoLine}${auto.repliedToday ? `, ${auto.repliedToday} replied` : ""}` : "";
  const label = [title + ": " + (data.toCall ? `${data.toCall} to call` : "nobody to call"), data.overdue ? `${data.overdue} overdue` : null, data.total ? `${data.done} of ${data.total} done` : null].filter(Boolean).join(", ") + autoLabel;
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`${label}. Open follow-ups`}
      onPress={() => router.push("/followups")}
      style={card}
      className="flex-row items-center gap-3.5 rounded-[22px] bg-card p-4"
    >
      <IconSquare icon="call-outline" size={44} />
      <View className="min-w-0 flex-1 gap-1.5">
        <Text className="text-[13px] font-medium text-muted">{title}</Text>
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className={data.toCall ? "text-[22px] font-extrabold tabular-nums text-ink" : "text-lg font-bold text-ink"}>{data.toCall ? `${data.toCall} to call` : "Nobody to call today"}</Text>
          {data.overdue > 0 ? <StatusChip label={`${data.overdue} overdue`} tone="red" dot /> : null}
        </View>
        {data.total > 0 ? (
          <View className="flex-row items-center gap-2.5">
            <Well className="h-1.5 flex-1 overflow-hidden rounded-full">
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: `${Math.round((data.done / data.total) * 100)}%`, backgroundColor: mark }} className="h-full rounded-full" />
            </Well>
            <Text className="text-xs font-medium text-muted">{`${data.done} of ${data.total} done`}</Text>
          </View>
        ) : null}
        {auto ? (
          <View className="mt-1 flex-row items-center gap-2 border-t border-line pt-2.5">
            <Ionicons name="chatbubble-ellipses-outline" size={15} color={t.muted} />
            <Text className="min-w-0 flex-1 text-xs font-medium text-muted">{autoLine}</Text>
            {auto.repliedToday > 0 ? <StatusChip label={`${auto.repliedToday} replied`} tone="green" /> : null}
          </View>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={20} color={t.muted} />
    </PressScale>
  );
}
