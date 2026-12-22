import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Card, Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dayLabel, time } from "@/lib/format";
import { useHomeSummary, useMembership } from "@/lib/member-queries";

function SmallButton({ label, icon, onPress, primary }: { label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void; primary?: boolean }) {
  const { brand, onBrand } = useBrand();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={primary ? { backgroundColor: brand } : undefined}
      className={`min-h-11 flex-1 flex-row items-center justify-center gap-2 rounded-xl px-3 ${primary ? "" : "border border-zinc-300 dark:border-zinc-700"}`}
    >
      <Ionicons name={icon} size={18} color={primary ? onBrand : "#71717a"} />
      <Text style={primary ? { color: onBrand } : undefined} className={`text-base font-semibold ${primary ? "" : "text-zinc-900 dark:text-zinc-50"}`}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Who you are, how long your plan has left, visits this month and your next class. */
export function MemberCard({ onRenew }: { onRenew: () => void }) {
  const router = useRouter();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const summary = useHomeSummary();
  // Name and number from the membership query: cached for offline, no 30-second polling (that's for the live card).
  const card = useMembership();
  const s = summary.data;

  return (
    <Card>
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1 gap-0.5">
          <Text numberOfLines={1} className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
            {card.data?.member.name ?? " "}
          </Text>
          {card.data ? <Text className="text-sm text-zinc-500 dark:text-zinc-400">{card.data.member.memberNumber}</Text> : null}
        </View>
        {s?.planName ? <Text className="text-sm font-medium text-zinc-600 dark:text-zinc-300">{s.planName}</Text> : null}
      </View>

      {summary.isPending ? (
        <View className="mt-3 gap-2">
          <Skeleton className="h-7 w-1/2" />
          <Skeleton className="h-5 w-2/3" />
        </View>
      ) : !s ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Couldn't load your plan. Try again" onPress={() => summary.refetch()} className="mt-3 min-h-11 justify-center">
          <Text className="text-base text-red-700 dark:text-red-400">{errorMessage(summary.error)} Tap to try again.</Text>
        </Pressable>
      ) : (
        <View className="mt-3 gap-1">
          <Text className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">
            {s.state === "frozen" ? "Frozen" : s.state === "none" ? "No active plan" : `${s.daysLeft} ${s.daysLeft === 1 ? "day" : "days"} left`}
          </Text>
          <Text className="text-base text-zinc-600 dark:text-zinc-400">{`${s.visitsThisMonth} ${s.visitsThisMonth === 1 ? "visit" : "visits"} this month`}</Text>
          {s.nextClass ? (
            <Text className="text-base text-zinc-600 dark:text-zinc-400">{`Next class: ${s.nextClass.name}, ${dayLabel(s.nextClass.startsAt, tz)} at ${time(s.nextClass.startsAt, tz)}`}</Text>
          ) : null}
        </View>
      )}

      <View className="mt-4 flex-row gap-3">
        <SmallButton label="Check-in card" icon="qr-code-outline" primary onPress={() => router.push("/card")} />
        <SmallButton label="Renew plan" icon="refresh-outline" onPress={onRenew} />
      </View>
    </Card>
  );
}
