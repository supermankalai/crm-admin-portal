import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { IconSquare } from "@/components/blocks";
import { Text } from "@/components/text";
import { useCardStyle } from "@/components/ui";
import { useReferrals } from "@/lib/member-queries";
import { useTheme } from "@/lib/theme";

/** Home: the way into Bring a friend, when the gym has guest passes on. */
export function FriendRow({ onOpen }: { onOpen: () => void }) {
  const q = useReferrals();
  const t = useTheme();
  const card = useCardStyle();
  const r = q.data;
  if (!r?.enabled) return null;
  const line = r.passesLeft > 0 ? (r.passesLeft === 1 ? "1 guest pass left this month" : `${r.passesLeft} guest passes left this month`) : "Share your link with friends";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Bring a friend. ${line}`} onPress={onOpen}>
      <View testID="friend-row" style={card} className="flex-row items-center gap-3 rounded-[22px] bg-card p-4">
        <IconSquare icon="people" size={44} />
        <View className="min-w-0 flex-1">
          <Text className="text-base font-bold text-ink">Bring a friend</Text>
          <Text className="text-sm text-muted">{r.rewardDays > 0 ? `${line} · ${r.rewardDays} days for you when they join` : line}</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={t.muted} />
      </View>
    </Pressable>
  );
}
