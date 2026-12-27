import { Linking, Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { ResponseOf } from "@fitcrm/shared/api/contract";
import { localDate, localTime } from "@fitcrm/shared/domain/dates";
import { clock, dueChip, whenText } from "@fitcrm/shared/domain/follow-ups";
import { StatusChip } from "@/components/status-chip";
import { Button, Card } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { markCallStarted, takeReturnedCall } from "@/lib/follow-up-queries";

export type FollowUpSummary = NonNullable<ResponseOf<"staffDashboard">["followUps"]>;

/**
 * Today's follow-ups at a glance: how many to call, how many are overdue, progress, and the next
 * lead with a Call button. Calling opens the Follow-ups list first, so the "How did the call go?"
 * sheet is there when the app comes back.
 */
export function FollowUpsCard({ data, tz, now }: { data: FollowUpSummary; tz: string; now: Date }) {
  const router = useRouter();
  const { brand, onBrand } = useBrand();
  const next = data.next;
  const due = next ? new Date(next.dueAt) : null;
  const overdueNext = due ? dueChip(due, now, tz) === "Overdue" : false;
  const when = due ? (localDate(due, tz) === localDate(now, tz) ? clock(localTime(due, tz)) : whenText(due, now, tz)) : "";

  const call = () => {
    if (!next) return;
    // A copy for the sheet: the list may open on a day that doesn't have this lead (older servers send no stage).
    const copy = next.firstName && next.stage && next.dated !== undefined ? { id: next.id, name: next.name, firstName: next.firstName, stage: next.stage, dueAt: next.dueAt, dated: next.dated } : null;
    markCallStarted(next.id, Date.now(), copy);
    router.push("/followups");
    Linking.openURL(`tel:${next.phone.replace(/[^\d+]/g, "")}`).catch(() => takeReturnedCall());
  };

  return (
    <Card className="gap-3.5">
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1 gap-1">
          <Text accessibilityRole="header" className="text-sm font-bold text-zinc-600 dark:text-zinc-400">
            Follow-ups today
          </Text>
          <Text className={data.toCall ? "text-3xl font-bold text-zinc-900 dark:text-zinc-50" : "text-xl font-bold text-zinc-900 dark:text-zinc-50"}>{data.toCall ? `${data.toCall} to call` : "Nobody to call today"}</Text>
        </View>
        {data.overdue > 0 ? <StatusChip label={`${data.overdue} overdue`} tone="red" /> : null}
      </View>
      {data.total > 0 ? (
        <View className="gap-1.5">
          <Text className="text-sm font-medium text-zinc-700 dark:text-zinc-300">{`${data.done} of ${data.total} done`}</Text>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
            <View className="h-full rounded-full bg-green-700" style={{ width: `${Math.round((data.done / data.total) * 100)}%` }} />
          </View>
        </View>
      ) : null}
      {next ? (
        <View className="flex-row items-center justify-between gap-3 rounded-2xl bg-zinc-100 p-3 dark:bg-zinc-800">
          <View className="min-w-0 flex-1 gap-0.5">
            <Text className={`text-xs font-medium ${overdueNext ? "text-red-700 dark:text-red-400" : "text-zinc-600 dark:text-zinc-400"}`}>{`Next up, ${when}`}</Text>
            <Text numberOfLines={1} className="text-base font-bold text-zinc-900 dark:text-zinc-50">
              {next.name}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Call ${next.name}`}
            onPress={call}
            className="min-h-12 flex-row items-center gap-1.5 rounded-xl px-4 active:opacity-80"
            style={{ backgroundColor: brand }}
          >
            <Ionicons name="call-outline" size={18} color={onBrand} />
            <Text className="text-[15px] font-bold" style={{ color: onBrand }}>
              Call
            </Text>
          </Pressable>
        </View>
      ) : null}
      <Button label="Open follow-ups" variant="secondary" onPress={() => router.push("/followups")} />
    </Card>
  );
}
