import { useEffect } from "react";
import { View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useBrand } from "@/hooks/use-brand";
import { useTheme } from "@/lib/theme";
import { useMotionAllowed } from "./motion";

/**
 * A bottom-tab icon. The selected tab sits on a 56×30 pill in the gym colour, which grows in
 * (about 200 ms) when the tab is chosen; the others are plain muted icons.
 */
export function TabIcon({ name, focused }: { name: keyof typeof Ionicons.glyphMap; focused: boolean }) {
  const { fill, onFill } = useBrand();
  const t = useTheme();
  const allowed = useMotionAllowed();
  const grow = useSharedValue(focused ? 1 : 0.6);
  useEffect(() => {
    grow.set(focused && allowed ? withTiming(1, { duration: 200, easing: Easing.out(Easing.cubic) }) : focused ? 1 : 0.6);
  }, [focused, allowed, grow]);
  const pill = useAnimatedStyle(() => ({ transform: [{ scaleX: grow.value }], opacity: 0.4 + 0.6 * ((grow.value - 0.6) / 0.4) }));
  return (
    <View style={{ width: 56, height: 30 }} className="items-center justify-center">
      {focused ? <Animated.View style={[{ position: "absolute", width: 56, height: 30, borderRadius: 15, backgroundColor: fill }, pill]} /> : null}
      <Ionicons name={name} size={20} color={focused ? onFill : t.muted} />
    </View>
  );
}
