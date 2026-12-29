import { useEffect } from "react";
import { View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useIsFocused } from "expo-router";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useBrand } from "@/hooks/use-brand";
import { useTheme } from "@/lib/theme";
import { useMotionAllowed } from "./motion";
import { useWellStyle } from "./neu";

/**
 * A bottom-tab icon. The selected tab is a 56×30 pill pressed into the bar, its icon in the gym
 * colour; the pill grows in (about 200 ms) when the tab is chosen. The others are plain muted icons.
 *
 * The tab bar draws every icon twice (a `focused` and an unfocused copy) and only flips their
 * opacity, so the `focused` copy is always mounted with `focused` true. The pill follows the
 * tab's real focus instead (each tab item has its own navigation context).
 */
export function TabIcon({ name, focused }: { name: keyof typeof Ionicons.glyphMap; focused: boolean }) {
  const { accent } = useBrand();
  const t = useTheme();
  const well = useWellStyle();
  const allowed = useMotionAllowed();
  const isFocused = useIsFocused();
  const active = focused && isFocused;
  const grow = useSharedValue(active ? 1 : 0.6);
  useEffect(() => {
    grow.set(active && allowed ? withTiming(1, { duration: 200, easing: Easing.out(Easing.cubic) }) : active ? 1 : 0.6);
  }, [active, allowed, grow]);
  const pill = useAnimatedStyle(() => ({ transform: [{ scaleX: grow.value }], opacity: 0.4 + 0.6 * ((grow.value - 0.6) / 0.4) }));
  return (
    <View style={{ width: 56, height: 30 }} className="items-center justify-center">
      {active ? <Animated.View testID="tab-pill" style={[{ position: "absolute", width: 56, height: 30, borderRadius: 15, ...well }, pill]} /> : null}
      <Ionicons name={name} size={20} color={active ? accent : t.muted} />
    </View>
  );
}
