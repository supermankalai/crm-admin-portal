import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useBrand } from "@/hooks/use-brand";
import { onColor } from "@/lib/colors";
import { useTheme } from "@/lib/theme";
import { useRaisedStyle } from "./neu";

/**
 * The round Quick actions button in the middle of the bottom bar: the gym colour with four squares,
 * standing a little above the bar. It opens the sheet instead of a screen.
 */
export function QuickButton({ onPress }: { onPress: () => void }) {
  const { accent } = useBrand();
  const t = useTheme();
  const raised = useRaisedStyle("small");
  return (
    <View className="flex-1 items-center">
      <Pressable
        testID="quick-actions-button"
        accessibilityRole="button"
        accessibilityLabel="Quick actions"
        accessibilityHint="Opens shortcuts"
        onPress={onPress}
        hitSlop={6}
        style={[raised, { backgroundColor: accent, borderColor: t.tabbar }]}
        className="-mt-5 h-[60px] w-[60px] items-center justify-center rounded-full border-4 active:opacity-90"
      >
        <Ionicons name="grid" size={24} color={onColor(accent)} />
      </Pressable>
    </View>
  );
}
